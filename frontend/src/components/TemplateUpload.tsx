import { useEffect, useState, type DragEvent } from "react";
import * as api from "../services/api";
import { usePreviewStore } from "../store/usePreviewStore";
import { useTemplatesStore } from "../store/useTemplatesStore";
import type { TemplateMarkers, UploadedTemplate } from "../types";
import { IconCheckCircle, IconFileText } from "./icons";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Disclosure } from "./ui/Disclosure";
import { Field } from "./ui/Field";
import { Modal } from "./ui/Modal";

const MAX_MB = 10;

const nameFromFile = (file: File) =>
  file.name
    .replace(/\.docx$/i, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .slice(0, 80);

function Markers() {
  const [markers, setMarkers] = useState<TemplateMarkers | null>(null);
  useEffect(() => {
    api.getTemplateMarkers().then(setMarkers, () => {});
  }, []);
  if (!markers) return null;
  const list = (items: TemplateMarkers["texts"]) => (
    <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-[9.5rem_1fr]">
      {items.map((m) => (
        <div key={m.name} className="contents">
          <dt className="font-mono text-fg">{`{{${m.name}}}`}</dt>
          <dd className="text-fg-muted max-sm:mb-1">{m.description}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] font-medium text-fg">Partes del informe, cada una sola en su párrafo</p>
        {list(markers.blocks)}
      </div>
      <div>
        <p className="text-[13px] font-medium text-fg">Datos, en cualquier texto, encabezado o pie de página</p>
        {list(markers.texts)}
      </div>
    </div>
  );
}

/** Add a Word template. `onUploaded` gets it as soon as it is saved. */
export function TemplateUpload({ onClose, onUploaded }: { onClose: () => void; onUploaded?: (template: UploadedTemplate) => void }) {
  const reload = useTemplatesStore((s) => s.load);
  const preview = usePreviewStore((s) => s.open);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [done, setDone] = useState<UploadedTemplate | null>(null);

  function choose(next: File | undefined) {
    if (!next) return;
    if (!/\.docx$/i.test(next.name)) {
      setError("Elige un documento de Word en formato .docx. Si es .doc o .dotx, ábrelo en Word y guárdalo como .docx.");
      return;
    }
    if (next.size > MAX_MB * 1024 * 1024) {
      setError(`El archivo pesa más de ${MAX_MB} MB. Reduce el tamaño de sus imágenes.`);
      return;
    }
    setError(null);
    setFile(next);
    if (!name.trim() || (file && name === nameFromFile(file))) setName(nameFromFile(next));
  }

  async function upload() {
    if (!file) return;
    setIsUploading(true);
    setError(null);
    try {
      const template = await api.uploadReportTemplate(name.trim(), file);
      await reload();
      onUploaded?.(template);
      setDone(template);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar la plantilla.");
    } finally {
      setIsUploading(false);
    }
  }

  if (done) {
    return (
      <Modal
        title="Plantilla lista"
        onClose={onClose}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                onClose();
                preview({ kind: "template", template: done });
              }}
            >
              Ver una muestra
            </Button>
            <Button onClick={onClose}>Listo</Button>
          </>
        }
      >
        <div className="flex gap-3">
          <IconCheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
          <div className="space-y-2 text-sm">
            <p className="font-semibold text-fg">{done.name}</p>
            {done.markers.length ? (
              <p className="text-fg-muted">
                Se conservan su portada y sus textos. Marcadores encontrados: {done.markers.map((m) => `{{${m}}}`).join(", ")}.
                {!done.markers.includes("contenido") && " Como no tiene {{contenido}}, los capítulos irán al final."}
              </p>
            ) : (
              <p className="text-fg-muted">
                No tiene marcadores: se usan su encabezado, pie de página, estilos y márgenes. El texto que traía no se guardó, para que
                no aparezca en otros informes.
              </p>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Cargar plantilla de Word"
      description="Los informes tomarán su diseño; las cifras siempre salen de la fuente de datos."
      onClose={onClose}
      dismissible={!isUploading}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isUploading}>
            Cancelar
          </Button>
          <Button onClick={upload} disabled={!file || !name.trim()} loading={isUploading}>
            Cargar plantilla
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}
        <label
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e: DragEvent) => {
            e.preventDefault();
            setIsDragging(false);
            choose(e.dataTransfer.files[0]);
          }}
          className={`flex min-h-24 cursor-pointer items-center gap-4 rounded-xl border border-dashed px-5 py-4 transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[rgb(var(--ring))] ${
            isDragging ? "border-primary bg-primary-subtle" : "border-line-strong hover:bg-surface-2"
          }`}
        >
          <IconFileText className="h-6 w-6 shrink-0 text-fg-muted" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block break-words text-sm font-semibold text-fg">{file ? file.name : "Elige un archivo .docx o arrástralo aquí"}</span>
            <span className="mt-0.5 block text-[13px] text-fg-muted">
              {file ? `${(file.size / 1024 / 1024).toFixed(1).replace(".", ",")} MB · Elegir otro` : `Hasta ${MAX_MB} MB, sin macros ni contraseña`}
            </span>
          </span>
          <input
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            aria-label="Archivo de Word"
            className="sr-only"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = ""; // choosing the same file again, once corrected, must count
            }}
          />
        </label>
        <Field label="Nombre" hint="Así aparecerá en la lista al generar un informe.">
          {(props) => <input {...props} type="text" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className="field-input" />}
        </Field>
        <Disclosure title="Marcadores" summary="Escríbelos en el Word para decir dónde va cada dato. Son opcionales.">
          <p className="mb-4 text-sm text-fg-muted">
            El recuadro de código, página, versión, fecha y clasificación se añade solo al pie de página, salvo que tu plantilla ya lo tenga.
          </p>
          <Markers />
          <Button
            size="sm"
            variant="secondary"
            className="mt-5"
            onClick={() => api.downloadTemplateExample().catch((err) => setError(err instanceof Error ? err.message : "No se pudo descargar el ejemplo."))}
          >
            Descargar un ejemplo con marcadores
          </Button>
        </Disclosure>
      </div>
    </Modal>
  );
}
