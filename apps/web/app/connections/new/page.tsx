import { NewConnectionForm } from '@/components/actions'

export default function NewConnection() {
  return (
    <div className="narrow-content">
      <h1>Connect AWS</h1>
      <p>Give this connection a name. The next page shows the steps to do in AWS.</p>
      <NewConnectionForm />
    </div>
  )
}
