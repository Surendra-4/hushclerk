let byKey = false;

// A press that no pointer made has no count of clicks. A click that a script makes is not the visitor's.
if (typeof document !== 'undefined') {
  document.addEventListener(
    'click',
    ({ isTrusted, detail }) => {
      if (isTrusted) byKey = detail === 0;
    },
    { capture: true, passive: true },
  );
}

/** Whether what the visitor pressed last was pressed with a key, or through a screen reader, and not with a pointer. */
export const pressedByKey = (): boolean => byKey;
