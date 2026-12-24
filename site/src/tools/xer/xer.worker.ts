import { expose } from '@odt/app-kit';
import { loadPdfFonts } from '../../ui/pdf-fonts';
import { createSession } from './session';

// The schedule is read and kept here, off the page's thread; session.ts says what the page can ask.
expose(createSession(loadPdfFonts));
