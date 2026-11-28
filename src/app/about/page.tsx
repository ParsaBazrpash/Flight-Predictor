export default function AboutPage() {
    return (
        <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
            <h1 className="text-3xl font-semibold tracking-tight">
                About the Project
            </h1>

            <p className="mt-4 text-ink-secondary">
                The RTX Predictive Analytics Application is a senior project
                developed by Group 5 at the University of Texas at Dallas.
                It focuses on predicting flight delays using historical flight
                data and machine learning.
            </p>

            <section className="mt-10 rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card">
                <h2 className="text-xl font-semibold tracking-tight">
                    The Problem
                </h2>

                <p className="mt-3 text-sm leading-7 text-ink-secondary">
                    Flight delays can disrupt travel plans and create uncertainty
                    for passengers and airline operations. Access to predictive
                    information can help users better understand potential delays
                    and make more informed decisions.
                </p>
            </section>

            <section className="mt-6 rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card">
                <h2 className="text-xl font-semibold tracking-tight">
                    How It Works
                </h2>

                <p className="mt-3 text-sm leading-7 text-ink-secondary">
                    The application allows users to search for flights and view
                    predictions about potential delays. Machine learning models
                    analyze flight-related data to estimate the probability of
                    a delay.
                </p>

                <ol className="mt-5 list-decimal space-y-3 pl-5 text-sm text-ink-secondary">
                   <li>
                    Search for a flight departing from Dallas (DFW or DAL)
                    using a flight number, destination, or date.
                   </li>
                   <li>
                    Select a flight from the matching search results.
                   </li>
                   <li>
                    {'Click "Predict" to request a flight delay prediction.'}
                   </li>
                   <li>
                    View the estimated delay probability, risk level, and
                    any available confidence information or contributing factors.
                   </li>
                </ol>
            </section>

            <section className="mt-6 rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card">
                <h2 className="text-xl font-semibold tracking-tight">
                    Project Scope    
                </h2>    

                <p className="mt-3 text-sm leading-7 text-ink-secondary">
                    The current project focuses on predicting flight delays
                    for domestic flights departing from Dallas-area airports,
                    including Dallas/Fort Worth International Airport (DFW)
                    and Dallas Love Field (DAL).
                </p>
            </section>            

        </main>
    );
    
}
