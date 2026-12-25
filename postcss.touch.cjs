const ACTIVE = /:active(?![\w-])/g;
const HOVER = /:hover(?![\w-])/;
const UNLESS_HOVERED = /:not\([^()]*:hover/;

function askedAround(rule) {
  for (let node = rule.parent; node; node = node.parent) {
    const asked = node.type === 'atrule' && node.name === 'media' && /\(hover:\s*(hover|none)\)/.exec(node.params);
    if (asked) return asked[1];
  }
  return null;
}

module.exports = () => ({
  postcssPlugin: 'yobi-touch-states',
  OnceExit(root, { AtRule }) {
    const under = (hover, rule, selectors) => new AtRule({ name: 'media', params: `(hover: ${hover})`, source: rule.source })
      .append(rule.clone({ selectors }));
    const rules = [];
    root.walkRules((rule) => { rules.push(rule); });
    for (const rule of rules) {
      const asked = askedAround(rule);
      if (asked === 'none') rule.selector = rule.selector.replace(ACTIVE, '[data-pressed]');
      if (asked) continue;
      const pressed = rule.selectors.filter((selector) => selector.search(ACTIVE) >= 0);
      const hovered = rule.selectors.filter((selector) => HOVER.test(selector) && !UNLESS_HOVERED.test(selector) && !pressed.includes(selector));
      if (pressed.length + hovered.length === 0) continue;
      const rest = rule.selectors.filter((selector) => !pressed.includes(selector) && !hovered.includes(selector));
      const added = [
        under('hover', rule, [...hovered, ...pressed]),
        ...(pressed.length > 0 ? [under('none', rule, pressed.map((selector) => selector.replace(ACTIVE, '[data-pressed]')))] : []),
      ];
      rule.after(added);
      if (rest.length > 0) rule.selectors = rest;
      else rule.remove();
    }
  },
});
module.exports.postcss = true;
