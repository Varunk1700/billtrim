import WorkloadForm from "./ui/workload-form";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">BillTrim</p>
        <h1 className="text-3xl font-semibold tracking-tight">How much could you save on your LLM bill?</h1>
        <p className="max-w-2xl text-zinc-700 dark:text-zinc-300">
          Describe each model you call and how you use it. BillTrim works out what you spend today and what cheaper models,
          caching, batching and routing could save, using each provider&apos;s published prices.
        </p>
      </header>
      <WorkloadForm />
    </main>
  );
}
