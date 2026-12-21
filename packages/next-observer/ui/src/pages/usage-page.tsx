import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { AiUsageReport } from '@/components/ai-usage'
import { PageHeader } from '@/components/page-header'

export function UsagePage() {
  const owner = useQuery({ queryKey: ['owner-session'], queryFn: api.ownerStatus, retry: false })
  return <div className="space-y-5">
    <PageHeader title="Usage & Costs" />
    {owner.data?.enabled && owner.data.email ? <AiUsageReport /> : (
      <p role="status" className="text-sm text-muted-foreground">
        {owner.isPending ? 'Checking owner access…' : 'Usage & Costs requires owner access.'}
      </p>
    )}
  </div>
}
