import { Spinner } from '@/components/working'

/** Between trip tabs: the brand spinner while the next tab loads from Salesforce. */
export default function TripTabLoading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-live="polite">
      <Spinner />
    </div>
  )
}
