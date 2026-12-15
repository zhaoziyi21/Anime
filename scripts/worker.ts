import { db } from "@/lib/db";
import { processJob } from "@/lib/generation";
import { processExportJob } from "@/lib/export";

// 单机最简 worker：DB 轮询 + 处理排队任务（不引入 Redis）。
// 按类型区分并发：视频任务单独限 2 路（避免长任务占满），其余类型最多 4 路。
const VIDEO_CONCURRENCY = 2;
const OTHER_CONCURRENCY = 4;
const POLL_MS = 1500;

async function tick() {
  const [videoJobs, otherJobs] = await Promise.all([
    db.job.findMany({
      where: { status: "QUEUED", type: "VIDEO" },
      orderBy: { createdAt: "asc" },
      take: VIDEO_CONCURRENCY,
    }),
    db.job.findMany({
      where: { status: "QUEUED", type: { not: "VIDEO" } },
      orderBy: { createdAt: "asc" },
      take: OTHER_CONCURRENCY,
    }),
  ]);
  const jobs = [...videoJobs, ...otherJobs];
  if (jobs.length) {
    await Promise.allSettled(
      jobs.map((j) => (j.type === "EXPORT" ? processExportJob(j.id) : processJob(j.id))),
    );
  }
}

async function main() {
  console.log("[worker] started, polling every", POLL_MS, "ms");
  for (;;) {
    try {
      await tick();
    } catch (e) {
      console.error("[worker] tick error:", e);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main();
