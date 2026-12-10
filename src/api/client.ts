/**
 * UI 只 import 这个文件。Metro 按平台换成 client.native.ts / client.web.ts，
 * 这里的转发只是给 TypeScript 与测试用的兜底。
 */
export * from './client.native';