export const POINTS_BACK = /上面|上述|以上|上方|前面|(?<![a-z])above(?![a-z])/i;
export const POINTS_ON = /下面|下方|以下|如下|(?<![a-z])(?:below|following)(?![a-z])/i;
export const TRANSFORM = /翻譯|翻译|翻成|譯成|译成|改寫|改写|潤飾|润饰|潤稿|润稿|校對|校对|摘要|總結|总结|(?<![a-z])(?:translate|rewrite|proofread|paraphrase|summari[sz]e|summary)(?![a-z])/i;
const RESPOND = /回覆|回复|回信|回這|回这|回那|回一封|(?<![a-z])(?:reply|respond)(?![a-z])/i;
export const COLON_END = /[：:]\s*$/;

export function worksOnText(line: string): boolean {
  return TRANSFORM.test(line) || RESPOND.test(line);
}
