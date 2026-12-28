/** Carries a message that is safe to show to the person using the app. */
export class AppError extends Error {
  constructor(status, message, options) {
    super(message, options);
    this.name = "AppError";
    this.status = status;
  }
}

export const publicMessage = (error) =>
  error instanceof AppError ? error.message : "Algo ha fallado. Mira el registro del servidor.";
