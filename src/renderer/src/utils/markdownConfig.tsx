import React, { createContext, use, useContext, useId, useMemo } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components, type ExtraProps, type Options } from 'react-markdown';
import { Box } from '@mantine/core';
import { Image } from 'lucide-react';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkBreaks from 'remark-breaks';
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly';
import { ShikiCodeBlock } from '../components/ShikiCodeBlock';
import { MermaidBlock } from '../components/chat/MermaidBlock';
import { isMermaidLanguage } from '../../../shared/mermaidFences';
import { repairSplitTableRows, tooManyTableCells } from '../../../shared/markdownTableRepair';
import { promoteDisplayMath, promoteInlineMath } from '../../../shared/inlineMathDelimiters';
import type { MarkdownLabels } from '../../../shared/markdownLabels';
import { citationHost } from '../../../shared/citations';
import { isHttpUrl } from '../../../shared/webUrl';
import { isKbCitationUrl } from '../../../shared/knowledgeBase';
import { OpenKbCitationContext } from './kbCitationLink';
import { MarkdownBoundary, PlainText } from './markdownFallback';
import { useKatexPlugins } from './katexRuntime';
import { rehypeTightTableColumns } from './markdownTableColumns';
import { rehypeCitationChips } from './citationChips';
import { remarkHtmlTags } from './markdownHtmlTags';
import { remarkAlerts } from './markdownAlerts';
import { scrollBehavior } from './motion';
import { fillTemplate } from '../../../shared/fillTemplate';

type RemarkRehypeOptions = NonNullable<Options['remarkRehypeOptions']>;

export const MarkdownLabelsContext = createContext<MarkdownLabels | null>(null);

function buildRemarkPlugins(labels: MarkdownLabels | null): NonNullable<Options['remarkPlugins']> {
  return [
    remarkGfm,
    remarkCjkFriendly,
    [remarkAlerts, { labels }],
    [remarkMath, { singleDollarTextMath: false }],
    remarkBreaks,
    remarkHtmlTags,
  ];
}

export const remarkPlugins = buildRemarkPlugins(null);

function footnoteOptions(labels: MarkdownLabels | null, prefix: string): RemarkRehypeOptions {
  return {
    clobberPrefix: prefix,
    footnoteLabel: labels?.footnotes,
    footnoteLabelTagName: 'p',
    footnoteLabelProperties: { className: labels ? ['md-footnotes-label'] : ['md-footnotes-label', 'md-hidden'] },
    ...(labels && {
      footnoteBackLabel: (referenceIndex: number, rereferenceIndex: number) =>
        fillTemplate(labels.footnoteBack, { n: `${referenceIndex + 1}${rereferenceIndex > 1 ? `-${rereferenceIndex}` : ''}` }),
    }),
  };
}

function keepKbCitations(url: string): string {
  return isKbCitationUrl(url) ? url : defaultUrlTransform(url);
}

export const BaseMarkdown: React.FC<BaseMarkdownProps> = (props) => {
  const { children } = props;
  const tooBig = useMemo(() => tooManyTableCells(children), [children]);
  if (tooBig) return <PlainText>{children}</PlainText>;
  return (
    <MarkdownBoundary source={children}>
      <DrawnMarkdown {...props} />
    </MarkdownBoundary>
  );
};

interface BaseMarkdownProps {
  children: string;
  components: Components;
  citationChips?: boolean;
}

const DrawnMarkdown: React.FC<BaseMarkdownProps> = ({ children, components, citationChips = false }) => {
  const labels = useContext(MarkdownLabelsContext);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const source = useMemo(
    () => promoteInlineMath(promoteDisplayMath(repairSplitTableRows(children))),
    [children],
  );
  const katexPlugins = useKatexPlugins(source);
  const remark = useMemo(() => buildRemarkPlugins(labels), [labels]);
  const remarkRehypeOptions = useMemo(() => footnoteOptions(labels, `md${id}-`), [labels, id]);
  const rehypePlugins = useMemo(
    () => [rehypeTightTableColumns, ...(citationChips ? [rehypeCitationChips] : []), ...katexPlugins],
    [katexPlugins, citationChips],
  );
  return (
    <ReactMarkdown
      urlTransform={keepKbCitations}
      remarkPlugins={remark}
      remarkRehypeOptions={remarkRehypeOptions}
      rehypePlugins={rehypePlugins}
      components={components}
    >
      {source}
    </ReactMarkdown>
  );
};

export const SharedCodeBlock: React.FC<{
  className?: string;
  children?: React.ReactNode;
}> = ({ className, children }) => {
  const match = /language-(\w+)/.exec(className ?? '');
  if (!match) {
    return <code className={className}>{children}</code>;
  }
  const code = String(children).replace(/\n$/, '');
  if (isMermaidLanguage(match[1])) {
    return <MermaidBlock code={code} />;
  }
  return <ShikiCodeBlock lang={match[1]} code={code} />;
};

function hasLanguageCodeClass(children?: React.ReactNode): boolean {
  const firstChild = Array.isArray(children) ? children[0] : children;
  if (!React.isValidElement<{ className?: string }>(firstChild)) return false;
  return /language-(\w+)/.test(firstChild.props.className ?? '');
}

export const SharedPreBlock: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  if (hasLanguageCodeClass(children)) {
    return <>{children}</>;
  }
  return <pre>{children}</pre>;
};

export const ScrollableTable: React.FC<React.ComponentPropsWithoutRef<'table'> & ExtraProps> = ({ node: _node, ...props }) => (
  <Box className="md-table-scroll">
    <table {...props} />
  </Box>
);

const InPageLink: React.FC<React.ComponentPropsWithoutRef<'a'> & { href: string }> = ({ href, onClick, ...props }) => {
  const handleClick: React.MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    const target = document.getElementById(decodeURIComponent(href.slice(1)));
    target?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  };
  return <a {...props} href={href} onClick={handleClick} />;
};

export const ExternalLink: React.FC<React.ComponentPropsWithRef<'a'> & ExtraProps> = ({ node: _node, href, onClick, ...props }) => {
  if (href?.startsWith('#')) return <InPageLink {...props} href={href} onClick={onClick} />;
  const openKbCitation = use(OpenKbCitationContext);
  const handleClick: React.MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);
    if (event.defaultPrevented || !href) return;
    if (isKbCitationUrl(href)) {
      event.preventDefault();
      openKbCitation(href);
      return;
    }
    if (!isHttpUrl(href)) return;
    event.preventDefault();
    void window.electronAPI.openExternalUrl(href);
  };

  return (
    <a
      {...props}
      href={href}
      onClick={handleClick}
      target="_blank"
      rel="noopener noreferrer"
    />
  );
};

export const MarkdownImage: React.FC<React.ComponentPropsWithoutRef<'img'> & ExtraProps> = ({ node: _node, src, alt, title }) => {
  const url = typeof src === 'string' ? src : '';
  const label = alt?.trim() || citationHost(url);
  if (!isHttpUrl(url)) return <>{label}</>;
  return (
    <ExternalLink href={url} title={title || url} className="md-image-link">
      <Image size="1em" aria-hidden />
      {label}
    </ExternalLink>
  );
};
