const TOKEN_KEY = 'water_access_token';

// Phiên đăng nhập lưu theo từng tab (sessionStorage) để nhiều tài khoản
// đăng nhập song song trên cùng một trình duyệt không ghi đè lẫn nhau.
// Dọn token cũ trong localStorage (bản trước dùng chung giữa các tab).
try {
  localStorage.removeItem(TOKEN_KEY);
} catch {
  // ignore
}

export const sessionToken = {
  get(): string | null {
    return sessionStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    sessionStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    sessionStorage.removeItem(TOKEN_KEY);
  },
};
