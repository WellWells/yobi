import React, { useContext } from 'react';
import type { ExtraProps } from 'react-markdown';
import type { CaptureTurn, MarkdownCaptureOptions, MarkdownCaptureRequest } from '../../../../shared/types';
import { ComparePrint } from './ComparePrint';
import { CapturePicturesContext, saidAbove } from './PlacePrint';
import { StockPrint } from './StockPrint';
import { WeatherPrint } from './WeatherPrint';
import { WidgetPrint } from './WidgetPrint';
import { DEFAULT_CAPTURE_MARGIN } from '../../../../shared/types';
import { cardTurns } from '../../../../shared/captureCard';
import { carriesCharts } from '../../../../shared/turnCharts';
import { widgetKey } from '../../../../shared/widgets/turnWidgets';
import {
  BaseMarkdown,
  MarkdownImage,
  MarkdownLabelsContext,
  SharedCodeBlock,
  SharedPreBlock,
} from '../../utils/markdownConfig';
import { captureCardCssVars, cardReadingVars } from '../../hooks/captureTheme';
import { CaptureContentThemeContext, captureContentTheme } from '../../utils/forcedCodeTheme';

const ExpandedDetails: React.FC<React.ComponentPropsWithoutRef<'details'> & ExtraProps> = ({ node: _node, ...props }) => (
  <details {...props} open />
);

const mdComponents = { pre: SharedPreBlock, code: SharedCodeBlock, img: MarkdownImage, details: ExpandedDetails };

const MarkdownBlock: React.FC<{ children: string }> = ({ children }) => (
  <div className="capture-md-content">
    <BaseMarkdown components={mdComponents}>{children}</BaseMarkdown>
  </div>
);

const MetaRow: React.FC<{ provider?: string; time?: string; tokens?: string }> = ({ provider, time, tokens }) => (
  provider || time || tokens ? (
    <div className="capture-meta">
      {provider && <span className="capture-chip">{provider}</span>}
      {time && <span className="capture-time">{time}</span>}
      {tokens && <span className="capture-tokens">{tokens}</span>}
    </div>
  ) : null
);

function chartWidth({ width, margin, cardLayout }: MarkdownCaptureOptions): number {
  const inside = width - 2 * (margin ?? DEFAULT_CAPTURE_MARGIN) - 2;
  return Math.floor(cardLayout === 'bubble' ? (inside - 52) * 0.92 - 38 : inside - 60) - 38;
}

const TurnCharts: React.FC<{ turn: CaptureTurn; options: MarkdownCaptureOptions }> = ({ turn, options }) => {
  const labels = useContext(MarkdownLabelsContext);
  if (!labels) return null;
  const card = { width: chartWidth(options), tone: options.cardTheme };
  return turn.charts?.map((item) => {
    if ('widget' in item) return <WidgetPrint key={widgetKey(item.widget)} item={item} labels={labels} tone={options.cardTheme} />;
    if ('weather' in item) return <WeatherPrint key={item.weather.n} item={item} labels={labels.weatherChart} {...card} />;
    if ('compare' in item) return <ComparePrint key="compare" item={item} labels={labels.stockChart} {...card} />;
    return <StockPrint key={item.chart.s} item={item} labels={labels.stockChart} {...card} />;
  });
};

const DocumentTurns: React.FC<{ request: MarkdownCaptureRequest }> = ({ request: { payload, options } }) => (
  <div className="capture-doc">
    {cardTurns(payload).map((turn, index) => (
      <section className="capture-doc-turn" key={`turn-${index}`}>
        {options.showPrompt && turn.prompt && (
          <div className="capture-prompt">
            <MarkdownBlock>{turn.prompt}</MarkdownBlock>
          </div>
        )}
        <TurnCharts turn={turn} options={options} />
        {turn.response && !saidAbove(turn) && <MarkdownBlock>{turn.response}</MarkdownBlock>}
      </section>
    ))}
  </div>
);

const DocumentBody: React.FC<{ request: MarkdownCaptureRequest }> = ({ request }) => (
  <>
    <MetaRow
      provider={request.options.showProvider ? request.payload.provider : ''}
      time={request.options.showTimestamp ? request.payload.timestamp : ''}
    />
    <DocumentTurns request={request} />
  </>
);

const BubbleBody: React.FC<{ request: MarkdownCaptureRequest }> = ({ request: { payload, options } }) => (
  <div className="capture-thread">
    {cardTurns(payload).map((turn, index) => (
      <div className="capture-turn" key={`turn-${index}`}>
        {turn.prompt && (
          <div className="capture-bubble-row">
            <div className="capture-bubble-user">
              <MarkdownBlock>{turn.prompt}</MarkdownBlock>
            </div>
          </div>
        )}
        {turn.response && (
          <div className="capture-bubble-ai">
            <MetaRow
              provider={options.showProvider ? turn.provider : ''}
              time={options.showTimestamp ? turn.timestamp : ''}
              tokens={options.showTokens ? turn.tokens : ''}
            />
            <TurnCharts turn={turn} options={options} />
            {!saidAbove(turn) && <MarkdownBlock>{turn.response}</MarkdownBlock>}
          </div>
        )}
      </div>
    ))}
  </div>
);

function sameContent(prev: { request: MarkdownCaptureRequest }, next: { request: MarkdownCaptureRequest }): boolean {
  const [a, b] = [prev.request, next.request];
  return a.payload === b.payload
    && a.options.cardLayout === b.options.cardLayout
    && a.options.showPrompt === b.options.showPrompt
    && a.options.showProvider === b.options.showProvider
    && a.options.showTimestamp === b.options.showTimestamp
    && a.options.showTokens === b.options.showTokens
    && (!carriesCharts(a.payload.turns)
      || (a.options.width === b.options.width && a.options.margin === b.options.margin && a.options.cardTheme === b.options.cardTheme));
}

const CardContent = React.memo<{ request: MarkdownCaptureRequest }>(({ request }) => (
  request.options.cardLayout === 'bubble' ? <BubbleBody request={request} /> : <DocumentBody request={request} />
), sameContent);

interface CaptureCardProps {
  request: MarkdownCaptureRequest;
  rootId?: string;
}

export const CaptureCard: React.FC<CaptureCardProps> = ({ request, rootId }) => {
  const { payload, options } = request;
  const bubble = options.cardLayout === 'bubble';
  const inheritedLabels = useContext(MarkdownLabelsContext);

  return (
    <MarkdownLabelsContext.Provider value={request.markdownLabels ?? inheritedLabels}>
    <CapturePicturesContext.Provider value={request.pictures}>
    <CaptureContentThemeContext.Provider value={captureContentTheme(options.cardTheme)}>
        <div
          {...(rootId ? { id: rootId } : {})}
          className="capture-card-root"
          style={{
            ...captureCardCssVars(options.cardTheme, { opacity: options.cardOpacity, background: options.background }),
            ...cardReadingVars(request.readingFont),
            width: options.width,
            background: options.background,
          } as React.CSSProperties}
        >
          <div
            className="capture-scene"
            style={{ background: options.background, ...(options.margin === undefined ? {} : { padding: options.margin }) }}
          >
            <article className={bubble ? 'capture-card capture-card-bubble' : 'capture-card'}>
              {payload.title && <h1 className="capture-title">{payload.title}</h1>}
              {options.showTokens && payload.tokensTotal && (
                <div className="capture-total-tokens">{payload.tokensTotal}</div>
              )}
              <CardContent request={request} />
            </article>
          </div>
        </div>
    </CaptureContentThemeContext.Provider>
    </CapturePicturesContext.Provider>
    </MarkdownLabelsContext.Provider>
  );
};
