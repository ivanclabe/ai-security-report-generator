import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { monthName, presetRange } from "../lib/period";
import { listCompanies } from "../services/api";
import { IconArrowRight } from "./icons";

/** Complete requests (company and period), so the assistant can start without asking back. */
function suggestions(company: string) {
  const { start } = presetRange("previous");
  const month = `${monthName(start)} de ${start.slice(0, 4)}`;
  return [
    { label: "Informe del mes pasado", prompt: `Genera el informe de seguridad de ${company} de ${month}.` },
    { label: "Solo alarmas críticas", prompt: `Genera el informe de ${company} de ${month} solo con las alarmas críticas.` },
    { label: "Versión para gerencia", prompt: `Genera un informe ejecutivo de ${company} de ${month}, para gerencia.` },
    { label: "Últimos tres meses", prompt: `Genera el informe de ${company} de los últimos tres meses.` },
  ];
}

/** Suggestions are written in the message box, not sent: the company or the month may be another. */
export function AssistantEmptyState({ onPick }: { onPick: (prompt: string, company: string) => void }) {
  const [company, setCompany] = useState("[empresa]");
  useEffect(() => {
    listCompanies()
      .then((companies) => companies[0] && setCompany(companies[0].name))
      .catch(() => {}); // the placeholder is selected for the user to type over it
  }, []);

  return (
    <div className="pt-4 sm:pt-12">
      <h2 className="text-xl font-semibold tracking-tight text-fg">¿Qué informe necesitas?</h2>
      <p className="mt-1 text-sm text-fg-muted">
        Di la empresa y el período. Con el informe listo, pide cambios o pregunta por sus alarmas.
      </p>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {suggestions(company).map(({ label, prompt }) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => onPick(prompt, company)}
              className="group flex w-full items-center gap-4 px-2 py-3 text-left hover:bg-surface-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-fg">{label}</span>
                <span className="mt-0.5 block text-[13px] text-fg-muted">{prompt}</span>
              </span>
              <IconArrowRight className="h-4 w-4 shrink-0 text-fg-subtle group-hover:text-fg" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-4 px-2 text-sm text-fg-muted">
        ¿Prefieres elegir los datos?{" "}
        <Link to="/informes/nuevo" className="font-medium text-primary-subtle-fg hover:underline">
          Usa el formulario
        </Link>
      </p>
    </div>
  );
}
