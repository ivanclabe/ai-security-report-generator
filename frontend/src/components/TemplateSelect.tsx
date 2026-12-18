import { useState } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { usePreviewStore } from "../store/usePreviewStore";
import { templateLabel } from "../store/useTemplatesStore";
import type { ReportTemplate } from "../types";
import { TemplateUpload } from "./TemplateUpload";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";

/** Which design the report gets; administrators can add one without leaving the form. */
export function TemplateSelect({
  templates,
  value,
  onChange,
}: {
  templates: ReportTemplate[];
  value: ReportTemplate | undefined;
  onChange: (key: string) => void;
}) {
  const isAdmin = useAuthStore((s) => s.me?.is_admin);
  const preview = usePreviewStore((s) => s.open);
  const [isUploading, setIsUploading] = useState(false);
  return (
    <div>
      <Field label="Plantilla" hint={value?.uploaded ? value.description : undefined}>
        {(props) => (
          <select {...props} value={value?.key ?? ""} onChange={(e) => onChange(e.target.value)} disabled={!value} className="field-input">
            {!value && <option value="">Cargando…</option>}
            {templates
              .filter((t) => t.available !== false)
              .map((t) => (
                <option key={t.key} value={t.key}>
                  {templateLabel(t)}
                </option>
              ))}
          </select>
        )}
      </Field>
      {(isAdmin || value?.uploaded) && (
        <div className="-mx-3 mt-1 flex flex-wrap">
          {isAdmin && (
            <Button size="sm" variant="link" onClick={() => setIsUploading(true)}>
              Cargar una de Word
            </Button>
          )}
          {value?.uploaded && (
            <Button size="sm" variant="link" onClick={() => preview({ kind: "template", template: value })}>
              Ver una muestra
            </Button>
          )}
        </div>
      )}
      {isUploading && <TemplateUpload onClose={() => setIsUploading(false)} onUploaded={(t) => onChange(t.key)} />}
    </div>
  );
}
