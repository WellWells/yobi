const LINE = 'var(--mantine-color-default-border)';
const hairline = {
  content: "''",
  position: 'absolute',
  height: '1px',
  'border-top': `0.5px solid ${LINE}`,
  'border-image': `linear-gradient(${LINE}, ${LINE}) 1`,
};

module.exports = {
  plugins: {
    'postcss-preset-mantine': { mixins: { hairline } },
    './postcss.touch.cjs': {},
  },
};
