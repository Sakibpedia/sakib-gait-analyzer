// Builds the Android APK: copies the web app into Android assets and runs Gradle.
import { cpSync, rmSync, mkdirSync, existsSync, copyFileSync, statSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = join(root, 'android');
const assetsWww = join(androidDir, 'app', 'src', 'main', 'assets', 'www');
const distDir = join(root, 'dist');

const ANDROID_HOME = process.env.ANDROID_HOME || 'C:/Android/sdk';
const GRADLE = process.env.GRADLE_BIN || 'C:/Android/gradle-8.11.1/bin/gradle.bat';
const JAVA_HOME = process.env.JAVA_HOME || 'C:/Program Files/Eclipse Adoptium/jdk-21.0.13.10002-hotspot';

/* 1. copy the shared web app into assets/www */
console.log('Copying web application into Android assets…');
rmSync(assetsWww, { recursive: true, force: true });
mkdirSync(assetsWww, { recursive: true });
cpSync(join(root, 'app'), assetsWww, { recursive: true });
const model = join(assetsWww, 'vendor', 'pose_landmarker_full.task');
if (!existsSync(model)) { console.error('Missing pose model in app/vendor. Run: node scripts/prepare-vendor.mjs (model must be present)'); process.exit(1); }

/* 2. ensure release keystore exists */
const ks = join(androidDir, 'app', 'sakib-release.keystore');
if (!existsSync(ks)) {
  console.log('Generating release keystore…');
  execFileSync(join(JAVA_HOME, 'bin', 'keytool.exe'), [
    '-genkeypair', '-v', '-keystore', ks, '-alias', 'sakib', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
    '-storepass', 'sakibgait', '-keypass', 'sakibgait',
    '-dname', 'CN=Sakib Gait Analyzer, OU=Digital Health, O=Sakib Gait Analyzer, L=Dhaka, C=BD'
  ], { stdio: 'inherit' });
}

/* 3. run gradle */
console.log('Running Gradle assembleRelease…');
const env = Object.assign({}, process.env, { ANDROID_HOME, ANDROID_SDK_ROOT: ANDROID_HOME, JAVA_HOME });
const gradleArgs = ['-p', androidDir, 'assembleRelease', '--no-daemon', '--console=plain'];
try {
  execFileSync('cmd.exe', ['/c', GRADLE, ...gradleArgs], { stdio: 'inherit', env, cwd: root });
} catch (e) {
  console.error('Gradle build failed'); process.exit(1);
}

/* 4. collect APK */
const apkDir = join(androidDir, 'app', 'build', 'outputs', 'apk', 'release');
const apks = existsSync(apkDir) ? readdirSync(apkDir).filter(f => f.endsWith('.apk')) : [];
if (!apks.length) { console.error('No APK produced'); process.exit(1); }
mkdirSync(distDir, { recursive: true });
const target = join(distDir, 'Sakib-Gait-Analyzer-2.0.0.apk');
copyFileSync(join(apkDir, apks[0]), target);
console.log('APK written:', target, (statSync(target).size / 1048576).toFixed(1) + ' MB');
