export const SIMPLIFIED_ONLY: ReadonlySet<string> = new Set([
  ...'们这个说为时对开发样网络软视频简还进应吗电现问题关实际过经动间从总长门车马见书东乐处级认识让请码层产业务构统设专报库无读语响获历选择类单变页图标节质优护边帮给钱买卖尔虽两态确义亚传华众儿账议论试验预览显复杂运营销费价备尝错误输链录启闭达结',
]);

const KANA = /[぀-ヿ]/;

export function hasSimplifiedChinese(text: string): boolean {
  if (KANA.test(text)) return false;
  for (const char of text) {
    if (SIMPLIFIED_ONLY.has(char)) return true;
  }
  return false;
}
