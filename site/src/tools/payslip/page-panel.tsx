import { placeOf } from '@odt/payslip/plan';
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Field, Select } from '../../ui/field';
import { assignmentOf, candidatesOf, employeeBefore } from './review';
import type { ReviewRow } from './review';
import {
  analysis,
  choices,
  choose,
  employees,
  label,
  pageImage,
  selectedRow,
  showPage,
  shownIndex,
  shownPage,
} from './store';

/** The widest a page is drawn, in pixels. Beyond this the letters gain nothing and the picture only grows. */
const MAX_WIDTH = 1600;
/** The narrowest. On a small screen the page keeps this width and scrolls sideways, so its text stays readable. */
const MIN_WIDTH = 640;

/** A drawn page: the address of its picture, or null when the page could not be drawn. */
interface Picture {
  page: number;
  /** Which request it answers. A page asked for again is drawn again, and its earlier picture is gone. */
  request: number;
  url: string | null;
}

/** The picture of a page of the job, or null while it is being drawn. `view` is the box it will be shown in. */
function usePagePicture(page: number | null, view: RefObject<HTMLElement | null>): Picture | null {
  // Another analysis may be of other files, in which the same page is another one.
  const found = analysis.value;
  const latest = useRef(0);
  const [picture, setPicture] = useState<Picture | null>(null);

  useEffect(() => {
    const request = ++latest.current;
    if (page === null) return;
    let url: string | undefined;
    const shown = Math.max(view.current?.clientWidth ?? 0, MIN_WIDTH) * Math.min(devicePixelRatio, 2);
    pageImage(page, Math.round(Math.min(shown, MAX_WIDTH))).then(
      (image) => {
        if (request !== latest.current) return;
        url = URL.createObjectURL(image);
        setPicture({ page, request, url });
        if (view.current !== null) view.current.scrollTop = 0;
      },
      () => {
        if (request === latest.current) setPicture({ page, request, url: null });
      },
    );
    return () => {
      if (url !== undefined) URL.revokeObjectURL(url);
    };
  }, [found, page, view]);

  return picture !== null && picture.page === page && picture.request === latest.current ? picture : null;
}

/** Who a page belongs to, as a choice the visitor can change. */
function Owner({ page }: { page: number }) {
  const current = analysis.value;
  if (current === null) return null;
  const found = current.pages[page].employee;
  const decided = choices.value.get(page);
  const owner = decided === undefined ? found : decided;
  const waiting = found === null && decided === undefined;
  const before = employeeBefore(current, assignmentOf(current, choices.value), page);
  const candidates = candidatesOf(current, page).filter((employee) => employee !== before);

  return (
    <Field
      label="This page belongs to"
      hint={waiting ? 'Nothing is written until this page is given to someone or left out.' : undefined}
    >
      <Select
        value={waiting ? '' : owner === null ? 'out' : String(owner)}
        onChange={(event) => {
          const { value } = event.currentTarget;
          if (value !== '') choose(page, value === 'out' ? null : Number(value));
        }}
      >
        {waiting && (
          <option value="" disabled>
            Choose an employee, or leave the page out
          </option>
        )}
        <option value="out">No one: leave this page out</option>
        {before !== null && (
          <optgroup label="The page before this one">
            <option value={before}>{label(before)}</option>
          </optgroup>
        )}
        {candidates.length > 0 && (
          <optgroup label="Found on this page">
            {candidates.map((employee) => (
              <option key={employee} value={employee}>
                {label(employee)}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Everyone on the list">
          {employees.value.map((employee) => (
            <option key={employee} value={employee}>
              {label(employee)}
            </option>
          ))}
        </optgroup>
      </Select>
    </Field>
  );
}

/** Steps through the pages of a payslip that has more than one. */
function Pager({ row }: { row: ReviewRow }) {
  const index = Math.min(shownIndex.value, row.pages.length - 1);
  return (
    <div class="payslip-pager">
      <Button
        size="sm"
        iconOnly
        icon="chevron-left"
        aria-label="The page before, of this payslip"
        disabled={index === 0}
        onClick={() => showPage(index - 1)}
      />
      <span>
        Page {index + 1} of {row.pages.length} of this payslip
      </span>
      <Button
        size="sm"
        iconOnly
        icon="chevron-right"
        aria-label="The next page of this payslip"
        disabled={index === row.pages.length - 1}
        onClick={() => showPage(index + 1)}
      />
    </div>
  );
}

/**
 * The page of the row that is selected in the table, large enough to read the name on it, with
 * the choice of who it belongs to. It is drawn one page at a time, on the visitor's own computer.
 */
export function PagePanel() {
  const row = selectedRow.value;
  const page = shownPage.value;
  const view = useRef<HTMLDivElement>(null);
  const picture = usePagePicture(page, view);
  const files = analysis.value?.files ?? [];

  if (row === null) {
    return <p class="payslip-step-wait">Choose a row of the table to see its page here, large enough to read.</p>;
  }
  if (page === null) {
    return (
      <div class="payslip-page">
        <h4>{row.employee === null ? 'No page' : label(row.employee)}</h4>
        <p>
          {row.notes.join(' ')} If their payslip is in {files.length > 1 ? 'one of the PDFs' : 'the PDF'}, choose the row of
          that page and give the page to them.
        </p>
      </div>
    );
  }

  const place = placeOf(page, files);
  const { name, pageCount } = files[place.file];
  const several = files.length > 1;
  const inFile = `Page ${place.page + 1} of ${several ? name : 'the payroll PDF'}`;

  return (
    <div class="payslip-page">
      <div class="payslip-page-head">
        <div class="payslip-page-title">
          <h4>
            {several && pageCount === 1 ? name : `Page ${place.page + 1} of ${pageCount}${several ? ` in ${name}` : ''}`}
          </h4>
          {row.employee !== null && <p>{label(row.employee)}</p>}
          {row.notes.length > 0 && <p>{row.notes.join(' ')}</p>}
          {row.pages.length > 1 && <Pager row={row} />}
        </div>
        <Owner page={page} />
      </div>
      <div ref={view} class="payslip-page-view scroll" role="region" aria-label={several ? inFile : `Page ${page + 1} of the PDF`} tabIndex={0}>
        {picture === null ? (
          <div class="skeleton" />
        ) : picture.url === null ? (
          <p class="payslip-page-fail">
            This page could not be drawn here. Open {several ? name : 'the PDF itself'} and look at page {place.page + 1}.
          </p>
        ) : (
          <img src={picture.url} alt={inFile} />
        )}
      </div>
    </div>
  );
}
