export const RESET_PASSWORD_PATH = '/reset-password';
export const RESET_PASSWORD_URL = `https://huoshui3.top${RESET_PASSWORD_PATH}`;

export const isResetPasswordPath = (pathname: string) =>
  pathname === RESET_PASSWORD_PATH || pathname === `${RESET_PASSWORD_PATH}/`;
