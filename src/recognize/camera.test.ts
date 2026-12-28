import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraError, describeCameraError, openCamera } from './camera';

afterEach(() => vi.unstubAllGlobals());

describe('describeCameraError', () => {
  it.each([
    ['NotAllowedError', /blocked/],
    ['NotFoundError', /No camera/],
    ['NotReadableError', /Another app/],
    ['AbortError', /couldn't be started: gone/],
  ])('explains %s and offers typing instead', (name, message) => {
    const text = describeCameraError(new DOMException('gone', name));
    expect(text).toMatch(message);
    expect(text).toMatch(/type your message/);
  });
});

describe('openCamera', () => {
  it('explains that the page must be secure', async () => {
    vi.stubGlobal('navigator', {});
    await expect(openCamera()).rejects.toThrow(/https or on localhost/);
  });

  it('never asks for the microphone', async () => {
    const getUserMedia = vi.fn().mockResolvedValue('stream');
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    await expect(openCamera()).resolves.toBe('stream');
    expect(getUserMedia.mock.calls[0]![0]).toMatchObject({ audio: false });
  });

  it('turns a refusal into a CameraError', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    await expect(openCamera()).rejects.toThrow(CameraError);
  });
});
