import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from './auth-provider';
import { AuthView } from './auth-view';
import { Navbar } from './navbar';
import { apiClient, ApiError } from '@/lib/api';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
  usePathname: () => '/dashboard',
}));

describe('Feature: Web Authentication & Navbar (BDD)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('checks email availability and registers a new user', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'checkEmail').mockResolvedValueOnce({
      email: 'alice@example.com',
      exists: false,
      available: true,
    });
    vi.spyOn(apiClient, 'register').mockResolvedValueOnce({
      user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
      token: 'jwt-1',
      refreshToken: 'rt-1',
    });

    render(
      <AuthProvider>
        <AuthView mode="register" />
      </AuthProvider>,
    );

    const emailInput = screen.getByLabelText(/Email Address/i);
    await user.type(emailInput, 'alice@example.com');
    await user.tab();

    expect(await screen.findByText(/Email is available/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Username$/i), 'alice');
    await user.type(screen.getByLabelText(/^Display Name$/i), 'Alice');
    await user.type(screen.getByLabelText(/^Password$/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /Sign Up/i }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/dashboard'));
  });

  it('logs in, handles error alert, and supports forgot/reset password', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'login')
      .mockRejectedValueOnce(new ApiError('Invalid credentials', 401))
      .mockResolvedValueOnce({
        user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
        token: 'jwt-1',
        refreshToken: 'rt-1',
      });

    vi.spyOn(apiClient, 'requestOtp')
      .mockRejectedValueOnce(new ApiError('Enter a valid email address or mobile number', 400, 'INVALID_IDENTIFIER'))
      .mockResolvedValueOnce({
        sent: true,
        channel: 'EMAIL',
        identifier: 'alice@example.com',
        devOtp: '123456',
      });
    vi.spyOn(apiClient, 'verifyOtp').mockResolvedValueOnce({
      user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
      token: 'jwt-1',
      refreshToken: 'rt-1',
    });

    const { rerender } = render(
      <AuthProvider>
        <AuthView mode="login" />
      </AuthProvider>,
    );

    await user.type(screen.getByLabelText(/Email or Mobile Number/i), 'bad');
    await user.click(screen.getByRole('button', { name: /Send OTP/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address or mobile number');

    await user.clear(screen.getByLabelText(/Email or Mobile Number/i));
    await user.type(screen.getByLabelText(/Email or Mobile Number/i), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: /Send OTP/i }));

    await user.type(await screen.findByLabelText(/6-Digit OTP/i), '123456');
    await user.click(screen.getByRole('button', { name: /Verify & Sign In/i }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/dashboard'));

    vi.spyOn(apiClient, 'forgotPassword').mockResolvedValueOnce({
      accepted: true,
      resetToken: 'tok-reset',
    });
    vi.spyOn(apiClient, 'resetPassword').mockResolvedValueOnce({ reset: true });

    rerender(
      <AuthProvider>
        <AuthView mode="forgot-password" />
      </AuthProvider>,
    );

    await user.type(screen.getByLabelText(/Registered Email/i), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: /Request Password Reset/i }));
    expect(await screen.findByText(/Reset token generated/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/New Password/i), 'NewPass123!');
    await user.click(screen.getByRole('button', { name: /Update Password/i }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/login'));

    // Also verify duplicate email availability check branch
    vi.spyOn(apiClient, 'checkEmail').mockResolvedValueOnce({
      email: 'taken@example.com',
      exists: true,
      available: false,
    });
    rerender(
      <AuthProvider>
        <AuthView mode="register" />
      </AuthProvider>,
    );
    await user.type(screen.getByLabelText(/Email Address/i), 'taken@example.com');
    await user.tab();
    expect(await screen.findByText(/Email address is already registered/i)).toBeInTheDocument();

    // Invalid email skips checkEmail; fresh forgot-password without resetToken shows info
    await user.clear(screen.getByLabelText(/Email Address/i));
    await user.type(screen.getByLabelText(/Email Address/i), 'bad');
    await user.tab();
  });

  it('handles forgot-password without dev token and unauthenticated navbar profile failure', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'forgotPassword').mockResolvedValueOnce({ accepted: true });
    render(
      <AuthProvider>
        <AuthView mode="forgot-password" />
      </AuthProvider>,
    );
    await user.type(screen.getByLabelText(/Registered Email/i), 'u@example.com');
    await user.click(screen.getByRole('button', { name: /Request Password Reset/i }));
    expect(await screen.findByText(/reset link has been sent/i)).toBeInTheDocument();

    window.localStorage.setItem('rp_access_token', 'broken-tok');
    vi.spyOn(apiClient, 'getProfile').mockRejectedValueOnce(new Error('Invalid'));
    const { container, unmount } = render(
      <AuthProvider>
        <Navbar />
      </AuthProvider>,
    );
    await waitFor(() => expect(container.querySelector('header')).toBeNull());
    unmount();

    // Navbar email fallback when name and username are null
    window.localStorage.setItem('rp_access_token', 'valid-tok');
    vi.spyOn(apiClient, 'getProfile').mockResolvedValueOnce({
      user: { id: 'u9', email: 'solo@example.com', username: null, name: null, avatarUrl: null },
    });
    render(
      <AuthProvider>
        <Navbar />
      </AuthProvider>,
    );
    expect(await screen.findByText('solo@example.com')).toBeInTheDocument();

    const BadConsumer = () => {
      useAuth();
      return null;
    };
    expect(() => render(<BadConsumer />)).toThrow(/must be used inside AuthProvider/);
  });

  it('renders navbar for authenticated user and logs out', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('rp_access_token', 'jwt-1');
    window.localStorage.setItem('rp_refresh_token', 'rt-1');
    vi.spyOn(apiClient, 'getProfile').mockResolvedValueOnce({
      user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
    });
    const logoutSpy = vi.spyOn(apiClient, 'logout').mockResolvedValueOnce({ loggedOut: true });

    render(
      <AuthProvider>
        <Navbar />
      </AuthProvider>,
    );

    expect(await screen.findByText('Alice')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Plan New Trip/i }));
    expect(pushMock).toHaveBeenCalledWith('/trips/new');
    await user.click(screen.getByRole('button', { name: /Log out/i }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledWith('rt-1'));
  });

  it('prompts for a nickname when authenticated user has name: null and updates user on submit', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('rp_access_token', 'jwt-1');
    vi.spyOn(apiClient, 'getProfile').mockResolvedValueOnce({
      user: { id: 'u-noname', email: 'otp@example.com', username: null, name: null, avatarUrl: null },
    });
    const updateProfileSpy = vi
      .spyOn(apiClient, 'updateProfile')
      .mockRejectedValueOnce(new ApiError('Server error', 500))
      .mockResolvedValueOnce({
        user: {
          id: 'u-noname',
          email: 'otp@example.com',
          username: null,
          name: 'Explorer',
          avatarUrl: null,
        },
      });

    render(
      <AuthProvider>
        <Navbar />
      </AuthProvider>,
    );

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { name: /What should we call you\?/i })).toBeInTheDocument();

    // Blank submission shows inline validation error
    await user.click(screen.getByRole('button', { name: /Save Nickname/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter a nickname');

    // Failed API call shows inline error
    await user.type(screen.getByLabelText(/Nickname/i), 'Explorer');
    await user.click(screen.getByRole('button', { name: /Save Nickname/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Server error');

    // Successful submission closes modal and updates navbar
    await user.click(screen.getByRole('button', { name: /Save Nickname/i }));
    await waitFor(() => expect(updateProfileSpy).toHaveBeenCalledWith({ name: 'Explorer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Explorer')).toBeInTheDocument();
  });
});
