// An error whose message is safe to send to the client
export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const handleApi = (fallback, run) => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }

    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ success: false, message: error.message });
    }

    console.error(`${fallback}:`, error);

    return res.status(500).json({ success: false, message: fallback });
  }
};
