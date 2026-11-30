import { FAQ_ITEMS } from "@/lib/faq";

export function Faq() {
  return (
    <section id="sss" className="space-y-5">
      <h2 className="text-center text-2xl font-semibold text-slate-800 sm:text-3xl dark:text-white">
        Aklındaki sorular, net cevaplar.
      </h2>
      <ul className="space-y-3">
        {FAQ_ITEMS.map((item, index) => (
          <li key={item.q}>
            <details className="group rounded-2xl bg-violet-50/80 px-4 py-3 open:bg-violet-50 dark:bg-slate-900 dark:open:bg-slate-800">
              <summary className="flex cursor-pointer list-none items-start gap-3 text-sm font-medium text-slate-800 dark:text-slate-100">
                <span className="mt-0.5 rounded-md bg-violet-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="flex-1">{item.q}</span>
                <span className="text-slate-400 group-open:hidden">+</span>
                <span className="hidden text-slate-400 group-open:inline">×</span>
              </summary>
              <p className="mt-2 pl-10 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {item.a}
              </p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
