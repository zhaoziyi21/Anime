import { execFile } from "node:child_process";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";

export const FFMPEG_PATH: string = ffmpegInstaller.path;

export function runFfmpeg(
  args: string[],
  opts?: { cwd?: string },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      FFMPEG_PATH,
      args,
      { maxBuffer: 200 * 1024 * 1024, cwd: opts?.cwd },
      (err, stdout, stderr) => {
        if (err) reject(new Error(stderr || String(err)));
        else resolve({ stdout, stderr });
      },
    );
  });
}
