// 官方素材库 · 图片分类。
// 这个文件同时被服务端（目录归类）和客户端（筛选面板）引用，
// 只放纯数据与纯函数，不要引入 node:fs 等仅服务端可用的模块。

export type ImageCategoryKey =
  | "character"
  | "placeholder"
  | "background"
  | "style";

export type ImageTemplateCategory = ImageCategoryKey | "other";

/** 面板顶部的筛选值：图片四分类 + 其他 + 全部 */
export type ImageCategoryFilter = "all" | ImageTemplateCategory;

export const OTHER_IMAGE_CATEGORY_LABEL = "其他";

/**
 * 官方图片素材的四个分类。
 * folder 为 public/templates/images 下的目录名，目录名为英文 slug，面板展示 label。
 */
export const IMAGE_TEMPLATE_CATEGORIES: ReadonlyArray<{
  key: ImageCategoryKey;
  label: string;
  folder: string;
}> = [
  { key: "character", label: "人物三视图", folder: "character" },
  { key: "placeholder", label: "占位图", folder: "placeholder" },
  { key: "background", label: "背景图", folder: "background" },
  { key: "style", label: "风格图", folder: "style" },
];

// 目录名 → 分类。英文目录名为准，同时兼容中文目录名，方便直接按中文名建目录。
const FOLDER_CATEGORY: Record<string, ImageCategoryKey> = {
  character: "character",
  人物三视图: "character",
  placeholder: "placeholder",
  占位图: "placeholder",
  background: "background",
  背景图: "background",
  style: "style",
  风格图: "style",
};

export function imageCategoryLabel(category: ImageTemplateCategory): string {
  if (category === "other") return OTHER_IMAGE_CATEGORY_LABEL;
  return (
    IMAGE_TEMPLATE_CATEGORIES.find((c) => c.key === category)?.label ??
    OTHER_IMAGE_CATEGORY_LABEL
  );
}

/**
 * 由相对 public/templates 的路径推导图片分类，例如：
 *   images/character/xxx.jpg → character
 *   images/placeholder/xxx.jpg → placeholder
 * 未放入约定分类目录的图片统一归入 other。
 */
export function imageCategoryOf(rel: string): ImageTemplateCategory {
  const parts = rel.replace(/\\/g, "/").split("/").filter(Boolean);
  const imagesIndex = parts.indexOf("images");
  if (imagesIndex >= 0 && parts.length > imagesIndex + 2) {
    const folder = parts[imagesIndex + 1];
    return FOLDER_CATEGORY[folder] ?? "other";
  }
  return "other";
}
