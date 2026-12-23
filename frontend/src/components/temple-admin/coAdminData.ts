import { actions } from './data';

// Share the Admin records; only the Co-Administrator differences live here.
export const coAdminActions = [
  { ...actions[0], title: 'Manage Dana Slots', action: undefined },
  actions[1],
  actions[2],
  { ...actions[3], title: 'Manage Family Members', to: '/family-members' },
];
