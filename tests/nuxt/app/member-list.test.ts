import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { expect, it } from 'vitest'
import type { TeamMember } from '#shared/types/team'
import MemberList from '~/components/team/MemberList.vue'

const member = (over: Partial<TeamMember>): TeamMember => ({ userId: 'u1', email: 'lan@example.com', displayName: 'Lan', role: 'STAFF', status: 'ACTIVE', source: 'STORE', isSelf: false, canDisable: true, canConfirmTransfers: false, ...over })

it('lets the owner grant transfer confirmation to an active staff member', async () => {
  const lan = member({})
  const owner = member({ userId: 'o', email: 'owner@example.com', role: 'OWNER', source: 'ORG', canDisable: false, canConfirmTransfers: true })
  const locked = member({ userId: 'u2', email: 'binh@example.com', status: 'DISABLED' })
  const { emitted } = await renderSuspended(MemberList, { props: { team: { members: [owner, lan, locked], invitations: [] }, mutationPending: false } })
  const toggles = screen.getAllByRole('switch', { name: 'Được xác nhận chuyển khoản' })
  expect(toggles).toHaveLength(1)
  await fireEvent.click(toggles[0]!)
  expect(emitted().setTransfer).toEqual([[lan, true]])
})
