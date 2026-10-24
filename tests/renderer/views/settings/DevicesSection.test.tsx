// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PersonalSpaceState, Result } from '@shared/ostler-api'
import { DevicesSection } from '@renderer/views/settings/sections/DevicesSection'
import { ConfirmProvider, ToastProvider } from '@renderer/ui'
import { installOstlerApi } from '../../fixtures/ostler-api'

const OFF: PersonalSpaceState = {
  on: false,
  folder: null,
  waitingForApproval: false,
  thisDeviceName: 'Studio-PC',
  joinCode: null,
  pulled: false,
  devices: [],
  requests: []
}

const ON: PersonalSpaceState = {
  on: true,
  folder: 'C:\\Users\\ann\\Google Drive\\My Drive\\Ostler',
  waitingForApproval: false,
  thisDeviceName: 'Studio-PC',
  joinCode: null,
  pulled: true,
  devices: [
    { deviceId: 'a'.repeat(32), name: 'Studio-PC', isThisDevice: true, revoked: false },
    { deviceId: 'b'.repeat(32), name: 'Laptop', isThisDevice: false, revoked: false }
  ],
  requests: []
}

const renderSection = () =>
  render(
    <ToastProvider>
      <ConfirmProvider>
        <DevicesSection />
      </ConfirmProvider>
    </ToastProvider>
  )

describe('Settings › Devices', () => {
  it('offers to keep devices in step when there is no personal space, then shows where it is', async () => {
    const createPersonalSpace = vi.fn(async (): Promise<Result<PersonalSpaceState | null>> => ({
      ok: true,
      value: ON
    }))
    installOstlerApi({
      getPersonalSpace: async () => ({ ok: true, value: OFF }),
      createPersonalSpace
    })
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my devices in step…' }))
    await waitFor(() => expect(createPersonalSpace).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('In Google Drive › My Drive › Ostler')).toBeInTheDocument()
    expect(screen.getByText('This PC')).toBeInTheDocument()
  })

  it('lists the devices, and removes another one only after the person confirms', async () => {
    const removeDevice = vi.fn(async (): Promise<Result<PersonalSpaceState>> => ({
      ok: true,
      value: { ...ON, devices: [ON.devices[0]] }
    }))
    installOstlerApi({ getPersonalSpace: async () => ({ ok: true, value: ON }), removeDevice })
    renderSection()
    expect(await screen.findByText('Laptop')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Remove…' })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Remove…' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove Laptop?' })
    expect(
      within(dialog).getByText(/stops getting changes to your projects, personal data and settings/)
    ).toBeInTheDocument()
    expect(removeDevice).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(removeDevice).toHaveBeenCalledWith('b'.repeat(32)))
  })

  it('shows a request with its code, allows it, and hides it on Not now', async () => {
    const requestId = 'c'.repeat(32)
    const request = { deviceId: requestId, deviceName: 'Tablet', code: '482915' }
    const allowDevice = vi.fn(async (): Promise<Result<PersonalSpaceState>> => ({
      ok: true,
      value: { ...ON, requests: [] }
    }))
    installOstlerApi({
      getPersonalSpace: async () => ({ ok: true, value: { ...ON, requests: [request] } }),
      allowDevice
    })
    renderSection()
    expect(
      await screen.findByText('Tablet wants to join. Check it shows 482915, then Allow.')
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(allowDevice).toHaveBeenCalledWith(requestId))
  })

  it('hides a request for this session when the person chooses Not now', async () => {
    const request = { deviceId: 'd'.repeat(32), deviceName: 'Tablet', code: '111222' }
    installOstlerApi({
      getPersonalSpace: async () => ({ ok: true, value: { ...ON, requests: [request] } })
    })
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByText(/wants to join/)).toBeNull()
  })

  it('joins from another PC: asks, shows the code to check, and waits for the first pull', async () => {
    const requestPairing = vi.fn(async (): Promise<Result<PersonalSpaceState>> => ({
      ok: true,
      value: { ...OFF, waitingForApproval: true, joinCode: '654321' }
    }))
    installOstlerApi({
      getPersonalSpace: async () => ({ ok: true, value: OFF }),
      requestPairing
    })
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Set up from my other device' }))
    await waitFor(() => expect(requestPairing).toHaveBeenCalledTimes(1))
    expect(
      await screen.findByText(
        'On your other PC, open Settings › Devices and allow Studio-PC. It shows 654321.'
      )
    ).toBeInTheDocument()
  })

  it('explains what is missing when no personal space is found here, and offers Look again', async () => {
    const requestPairing = vi.fn(async (): Promise<Result<PersonalSpaceState>> => ({
      ok: false,
      error: 'Ostler could not find your personal space on this PC.'
    }))
    installOstlerApi({
      getPersonalSpace: async () => ({ ok: true, value: OFF }),
      requestPairing
    })
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Set up from my other device' }))
    expect(
      await screen.findByText('Ostler could not find your personal space on this PC.')
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Look again' }))
    await waitFor(() => expect(requestPairing).toHaveBeenCalledTimes(2))
  })
})
