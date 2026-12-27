import React from 'react';
import { render, screen } from '@testing-library/react';
import XConnection from './XConnection';
import { getXConnectionStatus } from '../../api/adminApi';

jest.mock('../../api/adminApi', () => ({
  getXConnectionStatus: jest.fn(),
  authorizeXConnection: jest.fn(),
}));

test('shows the connected account and warns when reconnection is needed', async () => {
  getXConnectionStatus.mockResolvedValue({
    connected: true, username: 'thereplay_app', needs_reconnection: true
  });
  render(<XConnection />);
  expect(await screen.findByText('Connected: @thereplay_app')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Reconnect');
  expect(screen.getByRole('button', { name: 'Reconnect X account' })).toBeEnabled();
});

test('surfaces failure to load connection status', async () => {
  getXConnectionStatus.mockRejectedValue(new Error('unavailable'));
  render(<XConnection />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load X connection status');
  expect(screen.getByRole('button', { name: 'Connect X account' })).toBeDisabled();
});
