import type { Company } from "../types";
import { Field } from "./ui/Field";

export function CompanySelect({
  companies,
  value,
  onChange,
  hint,
}: {
  companies: Company[];
  value: string;
  onChange: (id: string) => void;
  hint?: string;
}) {
  return (
    <Field label="Empresa" hint={hint}>
      {(props) => (
        <select {...props} value={value} onChange={(e) => onChange(e.target.value)} className="field-input">
          <option value="" disabled>
            {companies.length ? "Elige una empresa" : "Cargando empresas…"}
          </option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
