import { expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const buildModule = pathToFileURL(resolve(import.meta.dirname, 'ffmpeg-build.ts')).href;
type BuildOptions = { candidate: boolean; prepare?: boolean; base: string };
const configure = async (options: BuildOptions) => {
    const { stdout } = await exec(process.execPath, [
        '--input-type=module',
        '-e',
        `import { createFfmpegBuildConfig } from ${JSON.stringify(buildModule)};
        globalThis.fetch = () => { throw new Error('Unexpected download'); };
        console.log(JSON.stringify(await createFfmpegBuildConfig(${JSON.stringify(options)})));`,
    ]);
    return JSON.parse(stdout);
};

it('previews an existing build without downloading inputs again', async () => {
    const result = await configure({ candidate: false, prepare: false, base: '/nested' });
    expect(result.copyTargets).toEqual([]);
    expect(JSON.parse(result.define.__ASB_FFMPEG_RUNTIME_ARCHIVE__).url).toBe('/nested/ffmpeg/runtime.tgz');
});
