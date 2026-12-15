import { CreateProjectCard } from "@/components/home/CreateProjectCard";
import { PlazaClient } from "@/components/works/PlazaClient";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-5xl">
      <section className="mb-8">
        <CreateProjectCard />
      </section>

      <PlazaClient />
    </div>
  );
}
