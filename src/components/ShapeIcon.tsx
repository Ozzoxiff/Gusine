import type { ReactNode } from "react";

const POLYGONS: Record<string, string> = {
  triangle: "4,19 15,5 21,16",
  equilateral: "12,4 21,19.5 3,19.5",
  isosceles: "12,3 18,20 6,20",
  rectangle: "4,15 15,5 20,12 9,21",
  rectangleAxis: "3,7 21,7 21,17 3,17",
  square: "5,5 19,5 19,19 5,19",
  parallelogram: "7,6 21,6 17,18 3,18",
  rhombus: "12,3 21,12 12,21 3,12",
  trapezoid: "7,6 17,6 21,18 3,18",
  deltoid: "12,3 19,11 12,21 5,11",
  polygon: "4,10 9,4 18,6 21,14 13,20 5,17",
  pentagon: "12,3 21,9.6 17.6,20 6.4,20 3,9.6",
  hexagon: "12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5",
  octagon: "8.5,3 15.5,3 21,8.5 21,15.5 15.5,21 8.5,21 3,15.5 3,8.5",
  dodecagon: "12,2.5 17,4 20.5,7.5 21.5,12 20.5,16.5 17,20 12,21.5 7,20 3.5,16.5 2.5,12 3.5,7.5 7,4",
  star5: "12,2.5 14.8,8.5 21.5,9.3 16.5,13.9 17.8,20.5 12,17.2 6.2,20.5 7.5,13.9 2.5,9.3 9.2,8.5",
};

interface ShapeIconProps {
  id: string;
  size?: number;
}

export function ShapeIcon({ id, size = 14 }: ShapeIconProps) {
  let body: ReactNode;

  if (id === "point") {
    body = <circle cx="12" cy="12" r="3" fill="currentColor" />;
  } else if (id === "segment") {
    body = (
      <>
        <line x1="5" y1="19" x2="19" y2="5" />
        <circle cx="5" cy="19" r="2" fill="currentColor" />
        <circle cx="19" cy="5" r="2" fill="currentColor" />
      </>
    );
  } else if (id === "ray") {
    body = (
      <>
        <line x1="5" y1="19" x2="20" y2="4" />
        <circle cx="5" cy="19" r="2.2" fill="currentColor" />
        <polyline points="14.5,4 20,4 20,9.5" />
      </>
    );
  } else if (id === "line") {
    body = (
      <>
        <line x1="3" y1="21" x2="21" y2="3" />
        <circle cx="8" cy="16" r="1.8" fill="currentColor" />
        <circle cx="16" cy="8" r="1.8" fill="currentColor" />
      </>
    );
  } else if (id === "circle") {
    body = <circle cx="12" cy="12" r="8.5" />;
  } else if (id === "ellipse") {
    body = <ellipse cx="12" cy="12" rx="9.5" ry="5.5" />;
  } else if (id === "right") {
    body = (
      <>
        <polygon points="5,4 5,20 20,20" />
        <polyline points="5,14.5 10.5,14.5 10.5,20" />
      </>
    );
  } else if (POLYGONS[id]) {
    body = <polygon points={POLYGONS[id]} />;
  } else {
    body = <circle cx="12" cy="12" r="8.5" />;
  }

  return (
    <svg
      className="shape-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {body}
    </svg>
  );
}