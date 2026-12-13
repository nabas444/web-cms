import { PageHeader } from '../design-system/components/PageHeader.jsx';

export function PageTitle({ title, breadcrumbs = [], subtitle = null, statusPills = null, actions = null }) {
  return (
    <PageHeader
      title={title}
      breadcrumbs={breadcrumbs}
      subtitle={subtitle}
      statusPills={statusPills}
      actions={actions}
      className="mb-1"
    />
  );
}
