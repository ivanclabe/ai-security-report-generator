import { useEffect, useState } from "react";
import { IconPlus } from "../components/icons";
import { TemplateUpload } from "../components/TemplateUpload";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { LoadingBlock } from "../components/ui/Spinner";
import { AdminPage } from "../layout/SectionPage";
import * as api from "../services/api";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { usePreviewStore } from "../store/usePreviewStore";
import { templateLabel, templateOrBuiltIn, useTemplatesStore } from "../store/useTemplatesStore";
import { toast } from "../store/useToastStore";
import type { ReportTemplate } from "../types";

function DeleteTemplate({ template, onClose }: { template: ReportTemplate; onClose: () => void }) {
  const reload = useTemplatesStore((s) => s.load);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setIsDeleting(true);
    setError(null);
    try {
      await api.deleteReportTemplate(template.key);
      await reload();
      toast("Plantilla eliminada.", "success");
      onClose();
    } catch (err) {
      setIsDeleting(false);
      setError(err instanceof Error ? err.message : "No se pudo eliminar la plantilla.");
    }
  }

  return (
    <Modal
      title={`¿Eliminar «${template.name}»?`}
      onClose={onClose}
      dismissible={!isDeleting}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isDeleting}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={remove} loading={isDeleting}>
            Eliminar plantilla
          </Button>
        </>
      }
    >
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <p className="text-sm text-fg-muted">
        Se borra para todo el equipo y no se puede recuperar. Los informes ya generados con ella no cambian; quien la tenga por defecto
        volverá al diseño de Invotecsa.
      </p>
    </Modal>
  );
}

export function TemplatesPage() {
  const { templates, error, load } = useTemplatesStore();
  const preferred = usePreferencesStore((s) => s.preferences.default_template);
  const updatePreferences = usePreferencesStore((s) => s.update);
  const preview = usePreviewStore((s) => s.open);
  const [isUploading, setIsUploading] = useState(false);
  const [deleting, setDeleting] = useState<ReportTemplate | null>(null);

  useEffect(() => {
    load();
  }, [load]);

  const current = templates && templateOrBuiltIn(templates, preferred);

  return (
    <AdminPage
      description="El diseño de los informes: el de Invotecsa o un documento de Word de tu equipo."
      actions={
        <Button onClick={() => setIsUploading(true)} icon={<IconPlus className="h-4 w-4" aria-hidden="true" />}>
          Cargar plantilla
        </Button>
      }
    >
      {error && (
        <Alert
          tone="danger"
          className="mb-6"
          action={
            <Button size="sm" variant="secondary" onClick={load}>
              Reintentar
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      {!templates ? (
        !error && <LoadingBlock label="Cargando plantillas…" />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {templates.map((t) => (
            <li key={t.key} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4">
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                  <span className="break-words">{templateLabel(t)}</span>
                  {current?.key === t.key && <Badge tone="primary">Tu plantilla por defecto</Badge>}
                  {t.available === false && <Badge tone="warning">Falta el archivo</Badge>}
                </p>
                <p className="mt-0.5 text-[13px] text-fg-muted">
                  {t.available === false
                    ? "El archivo no está en este servidor. Elimínala y cárgala de nuevo."
                    : t.uploaded
                      ? t.description
                      : "El diseño original de la aplicación, con la portada y los colores de Invotecsa."}
                </p>
              </div>
              <div className="-mx-3 flex flex-wrap">
                {current?.key !== t.key && t.available !== false && (
                  <Button
                    size="sm"
                    variant="link"
                    onClick={() => updatePreferences({ default_template: t.uploaded ? t.key : "" })}
                    aria-label={`Usar ${templateLabel(t)} por defecto`}
                  >
                    Usar por defecto
                  </Button>
                )}
                {t.uploaded && t.available !== false && (
                  <Button size="sm" variant="link" onClick={() => preview({ kind: "template", template: t })} aria-label={`Ver una muestra de ${t.name}`}>
                    Ver muestra
                  </Button>
                )}
                {t.uploaded && (
                  <Button size="sm" variant="link" onClick={() => setDeleting(t)} aria-label={`Eliminar ${t.name}`}>
                    Eliminar
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {isUploading && <TemplateUpload onClose={() => setIsUploading(false)} />}
      {deleting && <DeleteTemplate template={deleting} onClose={() => setDeleting(null)} />}
    </AdminPage>
  );
}
