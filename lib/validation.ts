import { z } from "zod";

export const registerSchema = z.object({
  account: z
    .string()
    .trim()
    .min(3, "账号至少 3 个字符")
    .max(64, "账号最多 64 个字符")
    .regex(/^[a-zA-Z0-9._@+\-]+$/, "账号只能包含字母、数字及 . _ @ + -"),
  password: z.string().min(8, "密码至少 8 位").max(128, "密码最多 128 位"),
  email: z
    .union([z.string().trim().email("邮箱格式不正确"), z.literal("")])
    .optional(),
});

export const loginSchema = z.object({
  account: z.string().trim().min(1, "请输入账号"),
  password: z.string().min(1, "请输入密码"),
});
