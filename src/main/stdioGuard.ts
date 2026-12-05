interface ErrorSource {
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export function ignoreBrokenStdio(streams: ErrorSource[] = [process.stdout, process.stderr]): void {
  for (const stream of streams) stream.on('error', () => {});
}
