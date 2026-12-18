import { ReportForm } from "../components/ReportForm";
import { Page, PageHeader } from "../components/ui/PageHeader";

export function GenerateReportPage() {
  return (
    <Page>
      <PageHeader title="Generar informe" />
      <ReportForm />
    </Page>
  );
}
