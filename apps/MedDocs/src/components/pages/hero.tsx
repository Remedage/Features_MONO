import { Link } from "react-router"

/** Home-page introduction and links into the clinical template library. */
export function HERO() {
  return (
    <div className="space-y-20">
      <section className="relative overflow-hidden rounded-3xl bg-teal-950 px-7 py-14 text-white sm:px-12 sm:py-20" aria-labelledby="home-title">
        <div className="absolute -right-20 -top-28 h-80 w-80 rounded-full border border-teal-700/50" />
        <div className="absolute -right-8 -top-16 h-56 w-56 rounded-full border border-teal-700/50" />
        <div className="relative max-w-2xl space-y-7">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-300">Clinical documentation, made clearer</p>
          <h1 id="home-title" className="text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">Better templates.<br />More focused care.</h1>
          <p className="max-w-xl text-lg leading-8 text-teal-100">Build consistent medical documents from adaptable templates for admission, assessment, and medication workflows.</p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Link to="/market" className="rounded-lg bg-white px-5 py-3 font-semibold text-teal-950 hover:bg-teal-50">Explore templates <span aria-hidden="true">→</span></Link>
            <span className="text-sm text-teal-200">Start with a template, shape it for your team</span>
          </div>
        </div>
      </section>
      <section className="space-y-8" aria-labelledby="home-details-title">
        <div className="max-w-2xl space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">A practical starting point</p>
          <h2 id="home-details-title" className="text-3xl font-semibold tracking-tight">Make documentation fit the work</h2>
          <p className="leading-7 text-muted-foreground">Choose a system-made template, customize its structure, and create a clear draft for your clinical workflow.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {[["01", "Choose a template", "Start with a familiar clinical document structure."], ["02", "Customize sections", "Add and remove sections to suit your team's process."], ["03", "Create a draft", "Prepare a consistent document ready for your workflow."]].map(([number, title, copy]) => <article key={number} className="rounded-xl border bg-white p-6"><span className="text-sm font-bold text-teal-700">{number}</span><h3 className="mt-4 font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{copy}</p></article>)}
        </div>
      </section>
    </div>
  )
}
