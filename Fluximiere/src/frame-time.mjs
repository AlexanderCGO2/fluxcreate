// Source times that land on a frame boundary must not fall a rounding error short of it and show the previous frame.
// 0.1 ms is far below one frame at any supported rate.
export const SOURCE_FRAME_EPSILON=1e-4;
