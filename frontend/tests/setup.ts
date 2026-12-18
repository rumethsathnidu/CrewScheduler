import { harness } from '../../backend/tests/harness';

export default async function setup() {
  const server = await harness(4314);
  return () => server.cleanup();
}
