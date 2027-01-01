// Original, simplified orientation drawing in the pilot's local map coordinates.
// Streets are schematic. No building locations or tile services are involved.
const streets = [
  "M-50 571L160 437L240 375L325 306L437 223L540 162",
  "M643 833L450 681L385 590L334 495L240 375L170 258",
  "M240 860L320 609L364 495L391 391L435 215",
  "M658 800L532 560L487 426L444 366L387 251",
  "M286 438L391 391L444 366L610 285L631 260",
  "M54 419Q239 530 507 477L605 463L681 356",
  "M355 610L532 560L712 429L876 348L1120 231",
  "M500 134L602 220L663 343L712 429L925 856",
  "M699 73L754 164L813 244L876 348L904 470L962 719",
  "M420 459L487 426L663 343L830 260",
  "M470 168L608 478L688 591",
  "M645 88L813 244L1140 428",
  "M484 785L622 702L928 547L1100 472",
];
const lanes = [
  "M90 515Q171 640 320 609L385 590",
  "M103 468Q176 562 346 544",
  "M135 430L276 574L254 642",
  "M206 404L235 461L210 553L239 631",
  "M326 510L270 605",
  "M270 439L251 551L287 607",
  "M194 613L249 553L237 501",
  "M299 628L350 660L437 672",
  "M350 614L335 674M377 613L359 681M399 626L384 681",
  "M243 427Q302 451 366 417M280 355L352 470M258 396L292 391L310 413L333 414L360 389L332 354",
  "M303 296L365 364L402 347L453 314L493 332L571 295",
  "M279 271L313 310M337 219L388 262M373 199L416 235",
  "M226 312L393 195M236 343L415 218M252 249L322 319M291 212L350 280M278 393L398 280",
  "M367 340L458 503M382 497L406 575M417 492L447 563M459 484L486 569",
  "M451 327L691 789M478 302L719 763M576 231L648 423M493 302L595 249M455 278L569 224M431 251L564 198",
  "M520 364L609 331M565 444L644 408M532 579L676 514M512 638L668 562",
  "M487 705L883 506M571 701L924 505M564 741L914 574M486 798L1075 536M654 568L820 846M687 552L854 874",
  "M592 469L912 293M662 365L721 473M700 185L929 627M723 127L804 316L908 513",
  "M680 199L849 544M647 166L869 640M710 460L803 649M688 266L814 209M737 455L871 387M746 503L889 435",
  "M745 484L888 412M725 399L855 336M747 676L1016 552M619 755L903 610",
  "M992 224L908 359L1108 477M1031 264L943 395L1135 502M1090 260L949 512L1102 618M859 361L1121 515M873 390L1121 542M888 440L1121 585M958 684L1112 376",
  "M-90 661L275 841M-110 700L307 892M173 670L59 886M221 708L139 852M277 699L157 881",
  "M13 44L329 286M49 10L374 254M90 -10L388 208M-55 130L243 346M0 193L191 333M188 10L-30 279M249 53L40 321M285 91L75 351M337 119L139 360",
  "M853 28L800 189L931 279L989 176ZM891 38L862 160L961 230M750 90L821 116L965 192",
];
const captions: [string, number, number, number][] = [
  ["Norra Stationsgatan", 242, 363, -40],
  ["S:t Eriksgatan", 344, 570, -74],
  ["Torsgatan", 392, 592, 56],
  ["Odengatan", 635, 500, -36],
  ["Sveavägen", 741, 462, 64],
  ["Dalagatan", 522, 568, 63],
  ["Birger Jarlsgatan", 901, 366, 77],
  ["Tegnérgatan", 744, 655, -27],
  ["Frejgatan", 535, 394, -25],
  ["Valhallavägen", 893, 274, 29],
  ["Karlbergsvägen", 161, 467, 11],
  ["Norrtullsgatan", 506, 199, 66],
  ["Rörstrandsgatan", 165, 567, 15],
  ["Vanadisvägen", 397, 381, -25],
];
export function Streets() {
  return (
    <g pointerEvents="none">
      <path
        fill="#d5ddc5"
        d="M383 600L514 564L553 642Q484 667 446 665ZM617 274Q630 185 691 192L729 282L671 321ZM632 510L693 462L730 562L666 595ZM-80 346L178 382L112 447L-80 519ZM518 60L644 45L661 140L535 166ZM906 71L1190 56L1190 379L1040 313Z"
      />
      <path
        fill="#b9d4db"
        d="M-40 502Q65 500 123 567Q165 619 279 656L485 709L479 753L294 701Q155 667 118 640L-40 589ZM553 30L717 42Q628 122 595 123Z"
      />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={lanes.join("")} stroke="#fffdf5" strokeWidth="4.3" />
        <path d={streets.join("")} stroke="#d4d0c3" strokeWidth="9" />
        <path d={streets.join("")} stroke="#fffdf5" strokeWidth="7.5" />
        <path
          d="M-20 435Q71 448 94 496Q181 642 363 684Q520 714 581 800"
          stroke="#afa999"
          strokeWidth="4"
        />
        <path
          d="M-20 435Q71 448 94 496Q181 642 363 684Q520 714 581 800"
          stroke="#fdfcf4"
          strokeDasharray="5 6"
          strokeWidth="2"
        />
      </g>
      <g fill="#797b71" fontSize="13" letterSpacing="3">
        <text x="161" y="185">
          SOLNA
        </text>
        <text x="787" y="708">
          NORRMALM
        </text>
        <text x="951" y="385" transform="rotate(58 951 385)">
          ÖSTERMALM
        </text>
      </g>
      <text
        x="55"
        y="576"
        fontSize="16"
        fontStyle="italic"
        fontFamily="var(--serif)"
        fill="#436d79"
        transform="rotate(30 55 576)"
      >
        Karlbergssjön
      </text>
    </g>
  );
}
export function StreetNames({ zoom }: { zoom: number }) {
  return (
    <g
      pointerEvents="none"
      className="streetNames"
      fontSize={Math.min(11, 17 / zoom)}
      fill="#484c44"
      stroke="#fffdf5"
      strokeWidth="2.2"
      paintOrder="stroke"
    >
      {captions.map(([name, x, y, a]) => (
        <text key={name} transform={`translate(${x} ${y}) rotate(${a})`}>
          {name}
        </text>
      ))}
    </g>
  );
}
