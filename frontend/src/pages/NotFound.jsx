import { Link } from 'react-router-dom'
import { EmptyState } from '../components/States'

export default function NotFound() {
  return (
    <EmptyState
      icon="?"
      title="No such page"
      body="That route does not exist in this application."
      action={
        <Link to="/" className="btn">
          Back to overview
        </Link>
      }
    />
  )
}
