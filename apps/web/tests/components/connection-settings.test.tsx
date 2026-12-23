import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConnectionPage } from '@/components/connection-page'
import { NewCodeForm, RemoveConnection, RenameForm } from '@/components/connection-settings'
import type { Connection } from '@/lib/types'
import { answer, fetchMock, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('connection settings', () => {
  it('saves a new name', async () => {
    answer(204)
    render(<RenameForm id="c-1" name="Production" />)
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Production')
    type('Name', 'Shop')
    click('Save name')
    expect((await screen.findByRole('status')).textContent).toBe('The name was saved.')
    expect(lastRequest()).toEqual(['PUT', '/api/connections/c-1/name', { name: 'Shop' }])
    expect(router.refresh).toHaveBeenCalled()
  })

  it('takes a new code without touching the save logs choice, and shows the new path', async () => {
    answer(200, { connection: { logPath: '/var/log/new.log' } })
    render(<NewCodeForm id="c-1" />)
    type('New connection code', 'whatbroke1|x')
    click('Test and save')
    expect((await screen.findByRole('status')).textContent).toContain('/var/log/new.log')
    expect(lastRequest()).toEqual(['POST', '/api/connections/c-1/connect', { code: 'whatbroke1|x' }])
    expect(screen.getByLabelText<HTMLTextAreaElement>('New connection code').value).toBe('')
  })

  it('keeps the code in the box when it is refused', async () => {
    answer(400, { error: 'AWS refused access.' })
    render(<NewCodeForm id="c-1" />)
    type('New connection code', 'whatbroke1|x')
    click('Test and save')
    expect((await screen.findByRole('alert')).textContent).toBe('AWS refused access.')
    expect(screen.getByLabelText<HTMLTextAreaElement>('New connection code').value).toBe('whatbroke1|x')
  })

  it('removes a connection only after the user says yes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
    render(<RemoveConnection id="c-1" demo={false} />)
    click('Remove connection')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(confirm.mock.lastCall![0]).toContain('delete the stack')

    confirm.mockReturnValueOnce(true)
    answer(204)
    click('Remove connection')
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/connections'))
    expect(lastRequest()).toEqual(['DELETE', '/api/connections/c-1', undefined])
  })

  it.each([
    ['pending', ['Remove connection']],
    ['connected', ['Check servers again']],
    ['error', ['Check servers again']],
  ] as const)('shows Remove at the top only before the connection is finished: %s', (status, buttons) => {
    const connection = { id: 'c-1', name: 'Shop', kind: 'aws', status } as Connection
    render(
      <ConnectionPage connection={connection} view="servers">
        x
      </ConnectionPage>,
    )
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(buttons)
  })
})
