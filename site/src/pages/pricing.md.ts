import type { APIRoute } from 'astro';
import { pricingText } from '../content/machine-files';

export const GET: APIRoute = () =>
  new Response(pricingText(), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
