const QUERY = '(hover: hover) and (pointer: fine)';

export default function hoverGate() {
  return {
    postcssPlugin: 'hover-gate',
    OnceExit(root, { AtRule }) {
      const rules = [];
      root.walkRules(/:hover/, rule => rules.push(rule));
      for (const rule of rules) {
        if (rule.parent.type === 'atrule' && rule.parent.params === QUERY) continue;
        const hover = rule.selectors.filter(s => s.includes(':hover'));
        const rest = rule.selectors.filter(s => !s.includes(':hover'));
        if (rest.length) {
          rule.cloneBefore({ selectors: rest });
          rule.selectors = hover;
        }
        const media = new AtRule({ name: 'media', params: QUERY });
        rule.replaceWith(media);
        media.append(rule);
      }
    }
  };
}
hoverGate.postcss = true;
