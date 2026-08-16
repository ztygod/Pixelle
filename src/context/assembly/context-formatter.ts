import type {ContextSection} from "../types.js";

/** 返回格式化的节字符串，或返回空白内容的空字符串。 */
export function formatContextSection(section: ContextSection): string {
  const content = section.content.trim();

  if (!content) {
    return "";
  }

  return section.title ? `## ${section.title}\n${content}` : content;
}
