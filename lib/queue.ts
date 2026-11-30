import { Queue, Worker, Job } from "bullmq";
import { BULLMQ_PREFIX, getQueueConnection } from "@/lib/redis";
import { ProviderFetchRunner, recoverInterruptedRuns } from "@/services/providers/fetch-runner";
import { getRunControl } from "@/services/providers/run-control-instance";
import { isProviderSource } from "@/types";
import type { FetchJobData } from "@/services/providers/run-control";

export type { FetchJobData } from "@/services/providers/run-control";

// BullMQ connection (no keyPrefix); run locks and progress live in services/providers/run-control
const connection = getQueueConnection();

export const providerQueue = new Queue<FetchJobData>("provider-fetch", {
  connection,
  prefix: BULLMQ_PREFIX,
});

export const initProviderWorker = () => {
  // Runs left "running" by a previous process become resumable gaps
  recoverInterruptedRuns().catch((error) =>
    console.error("Could not recover interrupted fetch runs:", error),
  );

  const worker = new Worker<FetchJobData>(
    "provider-fetch",
    async (job: Job<FetchJobData>) => {
      const { runId, source, action } = job.data;
      if (!runId || !isProviderSource(source)) {
        throw new Error(`Invalid fetch job data: ${JSON.stringify(job.data)}`);
      }
      if (action !== "fetch" && action !== "retry_gaps") {
        throw new Error(`Invalid fetch job action: ${action}`);
      }
      // The runner records every failure on the run itself; it only throws when
      // the run cannot even be loaded.
      return new ProviderFetchRunner(job.data).execute();
    },
    {
      connection,
      prefix: BULLMQ_PREFIX,
      // One fetch at a time: both sources share the Pi's bandwidth and the DB
      concurrency: 1,
      // Long rate-limit waits are fine: the runner keeps the job alive
      lockDuration: 60_000,
    },
  );

  worker.on("failed", async (job, error) => {
    console.error(`Fetch job ${job?.id} failed:`, error);
    const { source, runId } = job?.data ?? {};
    if (isProviderSource(source) && runId) {
      // Only frees the lock when this job's run still owns it
      await getRunControl()
        .releaseIfOwner(source, runId)
        .catch((err) => console.error("Could not release the run lock:", err));
    }
  });

  console.log("Provider worker started");
};
