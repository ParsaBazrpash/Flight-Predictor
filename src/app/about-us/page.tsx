
const teamMembers = [
  {
    name: "Parsa Bazrpash Amalgar",
    bio: "Software Engineer at Vanguard with experience in backend development, cloud systems, and API automation. His background includes full-stack development, AWS, and award-winning AI applications.",
    skills: ["Java", "Python", "Spring Boot", "AWS"],
  },
  {
    name: "Anthony Nguyen",
    bio: "Brings industry internship experience at Amazon and IBM, with a focus on agentic AI, workflow automation, and machine learning. His projects include neural-network applications and multi-agent systems.",
    skills: ["Machine Learning", "Agentic AI", "Neural Networks", "SQL"],
  },
  {
    name: "Noah Ferenczhalmy",
    bio: "Focuses on frontend engineering and human-centered software development. His experience includes building user-focused applications and studying machine learning and cloud computing.",
    skills: ["React", "TypeScript", "JavaScript", "Tailwind CSS"],
  },
  {
    name: "Fernando Flores",
    bio: "Founder and engineer of VaultMSB, a full-stack compliance and transaction logging platform. His experience spans application development, cloud services, databases, and autonomous robotics.",
    skills: ["React", "Node.js", "PostgreSQL", "AWS"],
  },
  {
    name: "Leslie Flores",
    bio: "Brings experience in relational databases, SQL, and database-backed application development. Her background also includes frontend development and collaborative software projects using Git and GitHub.",
    skills: ["SQL", "JavaScript", "React", "Next.js", "TypeScript"],
  },
  {
    name: "Jacob DeHoyos",
    bio: "Has two years of data analyst internship experience involving data pipelines, dashboards, and analytics. His background combines machine learning, data visualization, and user-centered design.",
    skills: ["Python", "R", "SQL", "Tableau", "Figma"],
  },
  {
    name: "Youssef Higazy",
    bio: "Experienced in developing client-facing platforms, distributed backend systems, and cloud infrastructure. His work includes frontend engineering, AWS modernization, and scalable application development.",
    skills: ["React", "Next.js", "TypeScript", "Java", "AWS"],
  },
];


export default function AboutUsPage() {
    return (
        <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
            <h1 className="text-3xl font-semibold tracking-tight">
                Meet the Team
            </h1>

            <p className="mt-4 text-ink-secondary">
                We are Group 5, a team of seven software engineering students
                at the University of Texas at Dallas collaborating on the
                RTX-sponsored Predictive Analytics Application. Our team
                combines experience in full-stack development, machine
                learning, data engineering, cloud technologies, and
                user-centered design to develop a system focused on
                predicting flight delays.
            </p>

            <section className="mt-10">
                <h2 className="text-xl font-semibold tracking-tight">
                    Our Team Members
                </h2>

                <div className="mt-6 grid gap-6 md:grid-cols-2">
                    {teamMembers.map((member) => (
                    <article
                        key={member.name}
                        className="rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card"
                    >
                        <h3 className="text-lg font-semibold tracking-tight">
                        {member.name}
                        </h3>

                        <p className="mt-3 text-sm leading-7 text-ink-secondary">
                        {member.bio}
                        </p>

                        <div className="mt-5 flex flex-wrap gap-2">
                        {member.skills.map((skill) => (
                            <span
                            key={skill}
                            className="rounded-[--radius-sm] bg-accent-soft px-3 py-1 text-xs font-medium text-ink-primary"
                            >
                            {skill}
                            </span>
                        ))}
                        </div>
                    </article>
                    ))}
                </div>
            </section>


        </main>
    );
}
