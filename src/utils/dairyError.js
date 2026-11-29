/*
 * Every dairy error carries a code (and the values its sentence needs) so
 * the app can show it in the farmer's language. The English message is
 * the fallback.
 */
export class DairyError extends Error {
  constructor(code, message, { status = 400, params } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.params = params;
  }
}

export const handleDairy = (label, handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (error instanceof DairyError) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        params: error.params,
        message: error.message,
      });
    }

    if (error.name === 'VersionError') {
      return res.status(409).json({
        success: false,
        code: 'order_changed',
        message: 'This order was just updated. Please refresh and try again.',
      });
    }

    console.error(`${label} ERROR:`, error);

    return res.status(500).json({
      success: false,
      code: 'server',
      message: 'Something went wrong. Please try again.',
    });
  }
};
