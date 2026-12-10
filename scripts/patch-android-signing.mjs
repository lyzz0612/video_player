// expo prebuild 生成的 android/app/build.gradle 里 release 默认用 debug 签名。
// 这里在 prebuild 之后改成读环境变量里的发布签名，只在 CI 里运行。
//
// 需要的环境变量：JKS_FILE、JKS_STORE_PASSWORD、JKS_KEY_ALIAS、JKS_KEY_PASSWORD
import fs from 'node:fs';
import path from 'node:path';

const required = ['JKS_FILE', 'JKS_STORE_PASSWORD', 'JKS_KEY_ALIAS', 'JKS_KEY_PASSWORD'];
const missing = required.filter((name) => !process.env[name]);

// 缺签名信息直接失败，避免悄悄发出 debug 签名的包
if (missing.length > 0) {
  console.error(`缺少环境变量：${missing.join(', ')}`);
  process.exit(1);
}

if (!fs.existsSync(process.env.JKS_FILE)) {
  console.error(`keystore 不存在：${process.env.JKS_FILE}`);
  process.exit(1);
}

const gradleFile = path.join('android', 'app', 'build.gradle');
let gradle = fs.readFileSync(gradleFile, 'utf8');

const releaseConfig = `
        release {
            storeFile file(System.getenv("JKS_FILE"))
            storePassword System.getenv("JKS_STORE_PASSWORD")
            keyAlias System.getenv("JKS_KEY_ALIAS")
            keyPassword System.getenv("JKS_KEY_PASSWORD")
        }`;

// 已经打过补丁（重复运行）
if (gradle.includes('System.getenv("JKS_FILE")')) {
  console.log('签名配置已存在，跳过');
  process.exit(0);
}

const signingBlock = /signingConfigs\s*\{/;

if (!signingBlock.test(gradle)) {
  console.error('build.gradle 里找不到 signingConfigs 块，prebuild 模板可能变了');
  process.exit(1);
}

gradle = gradle.replace(signingBlock, (match) => `${match}${releaseConfig}`);

// buildTypes.release 里的 signingConfig 从 debug 改成 release
const releaseBuildType = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;

if (!releaseBuildType.test(gradle)) {
  console.error('buildTypes.release 里找不到 signingConfig signingConfigs.debug，prebuild 模板可能变了');
  process.exit(1);
}

gradle = gradle.replace(releaseBuildType, '$1signingConfig signingConfigs.release');
fs.writeFileSync(gradleFile, gradle);
console.log('已写入 release 签名配置');
