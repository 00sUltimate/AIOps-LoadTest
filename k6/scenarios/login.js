import { login, logout, profile, refresh } from '../api/auth.js';
import { account } from '../config/accounts.js';

export function withSession(action) {
  const user = account();
  let tokens = login(user);
  if (!tokens) return;
  try {
    if (!profile(tokens.accessToken, user.email)) return;
    if (action) {
      action(tokens.accessToken);
    } else {
      const rotated = refresh(tokens);
      if (!rotated) return;
      tokens = rotated;
      profile(tokens.accessToken, user.email);
    }
  } finally {
    logout(tokens);
  }
}
