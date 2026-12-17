import { ToolCategory } from './tools';

export interface ArticleTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface ArticleLink {
  label: string;
  href: string;
}

export interface ArticleSection {
  heading: string;
  subheading?: string;
  content: string[];
  bullets?: string[];
  table?: ArticleTable;
  links?: ArticleLink[];
  keyTakeaway?: string;
}

export interface ArticleDefinition {
  slug: string;
  title: string;
  description: string;
  category: ToolCategory;
  datePublished: string;
  dateModified: string;
  author: {
    name: string;
    role: string;
  };
  readTimeMinutes: number;
  primaryKeyword: string;
  secondaryKeywords: string[];
  relatedToolIds: string[];
  relatedArticleSlugs?: string[];
  sections: ArticleSection[];
}

export const ARTICLES: ArticleDefinition[] = [
  {
    slug: 'how-to-compress-images-without-losing-quality',
    title: 'How to Compress Images Without Losing Quality: Lossy vs. Lossless Guide',
    description:
      'Learn how lossless and lossy image compression work, how JPEG, PNG, and WebP handle quality and transparency, and when resizing dimensions helps reduce file size.',
    category: 'image',
    datePublished: '2026-11-17T08:00:00Z',
    dateModified: '2026-12-03T03:00:00Z',
    author: {
      name: 'ToolBox Engineering Team',
      role: 'Web Performance Specialists',
    },
    readTimeMinutes: 6,
    primaryKeyword: 'how to compress images without losing quality',
    secondaryKeywords: [
      'lossless image compression',
      'compress images without losing quality',
      'reduce image file size',
      'image compression vs resizing',
    ],
    relatedToolIds: ['image-compressor', 'image-resizer', 'png-to-webp', 'jpg-to-png'],
    relatedArticleSlugs: ['how-to-resize-image-in-pixels'],
    sections: [
      {
        heading: 'What "Compressing Without Losing Quality" Actually Means',
        content: [
          'Reducing an image file size without visible quality loss depends on choosing the right combination of format, encoding method, and pixel dimensions. Not every compression operation is mathematically lossless, and attempting to force a lossless format onto a complex photograph often yields minimal savings.',
          'In practice, effective web optimization balances two goals: keeping edges, typography, and subject detail sharp to the human eye while removing redundant color data and unnecessary camera metadata.',
        ],
        keyTakeaway:
          'Perceptually lossless results usually come from picking the right format first—lossless for flat graphics, controlled lossy for photos.',
      },
      {
        heading: 'Lossless vs. Lossy Compression Explained',
        content: [
          'Lossless compression reorganizes pixel data so that every decoded pixel remains identical to the original image. It works best for screenshots, UI icons, diagrams, and logos with sharp edges and solid colors.',
          'Lossy compression discards subtle color and high-frequency detail that the human eye rarely notices at normal viewing distances. Adjusting JPEG or WebP quality around 80% often cuts file size substantially with little visible difference, though repeated lossy re-saves gradually degrade quality.',
        ],
        table: {
          caption: 'Comparison of Common Web Image Formats in Browser Workflows',
          headers: ['Format', 'Compression Type', 'Transparency (Alpha)', 'Best Use Case'],
          rows: [
            ['JPEG (.jpg)', 'Lossy', 'No (fills solid background)', 'Photographs, hero banners, natural scenes'],
            ['PNG (.png)', 'Lossless', 'Yes (full alpha channel)', 'Logos, UI screenshots, sharp text graphics'],
            ['WebP (.webp)', 'Lossy or Lossless', 'Yes (full alpha channel)', 'Modern web delivery for both photos and graphics'],
          ],
        },
      },
      {
        heading: 'Pixel Dimensions vs. File Size and Transparency Preservation',
        content: [
          'Compression changes how efficiently existing pixels are encoded, whereas resizing changes how many pixels exist in the image. A 4000 × 3000 px photo uploaded for a 600 × 600 px card carries millions of extra pixels that compression alone cannot fully hide.',
          'Transparency also behaves differently across formats. In the ToolBox Image Compressor, PNG and WebP outputs preserve transparent backgrounds, while converting a transparent PNG to JPEG automatically fills the transparent area with white because JPEG does not support an alpha channel.',
        ],
        bullets: [
          'Resize oversized photos to your target display dimensions before compressing.',
          'Keep PNG or WebP when transparent backgrounds must stay intact.',
          'Expect compression results to vary: an already-compressed JPEG saved at 95% quality can occasionally become larger if re-encoded.',
        ],
        links: [
          { label: 'Open Image Compressor', href: '/tools/image/image-compressor' },
          { label: 'Open Image Resizer', href: '/tools/image/image-resizer' },
        ],
      },
      {
        heading: 'Practical Browser-Based Optimization Examples',
        content: [
          'Because ToolBox image utilities process files inside your browser using the HTML5 Canvas API (for files up to 50 MB), you can test format and quality trade-offs without uploading assets to external servers.',
        ],
        bullets: [
          'Product photo (JPEG, 80% quality): Use the Image Compressor at 75%–85% quality to shrink camera photos for blog posts or storefronts.',
          'Transparent logo (PNG to WebP): Use PNG to WebP when you want smaller web assets while keeping alpha transparency.',
          'Compatibility conversion (JPG to PNG): Use JPG to PNG when an editing workflow or template explicitly requires a PNG container.',
        ],
        links: [
          { label: 'Convert PNG to WebP', href: '/tools/image/png-to-webp' },
          { label: 'Convert JPG to PNG', href: '/tools/image/jpg-to-png' },
        ],
        keyTakeaway:
          'Combine pixel resizing with format-appropriate compression for the cleanest balance between sharpness and download speed.',
      },
    ],
  },
  {
    slug: 'guide-to-merging-pdfs-securely',
    title: 'Guide to Merging PDFs Securely: Order, Signatures, and Browser Processing',
    description:
      'Learn how client-side PDF merging combines documents in local browser memory, how to preserve page order, and what happens with encrypted or digitally signed PDFs.',
    category: 'pdf',
    datePublished: '2026-11-17T08:00:00Z',
    dateModified: '2026-12-03T03:00:00Z',
    author: {
      name: 'ToolBox Security Team',
      role: 'Document Security Analysts',
    },
    readTimeMinutes: 5,
    primaryKeyword: 'how to merge pdfs securely',
    secondaryKeywords: [
      'is combine pdf safe',
      'merge pdf without uploading',
      'combine pdf documents securely',
    ],
    relatedToolIds: ['pdf-merger', 'pdf-splitter', 'pdf-compressor'],
    relatedArticleSlugs: ['how-to-reduce-pdf-file-size-online'],
    sections: [
      {
        heading: 'Why Browser-Side PDF Merging Protects Sensitive Files',
        content: [
          'When you combine contracts, tax statements, medical records, or HR onboarding packets using server-based upload tools, your files travel over the network and reside temporarily on third-party infrastructure.',
          'The ToolBox PDF Merger avoids remote file uploads by processing documents directly inside your browser using the HTML5 File API and the pdf-lib library. Your PDF bytes stay in local device memory while pages are copied into a new combined document.',
        ],
        keyTakeaway:
          'Browser-side merging keeps document contents on your own device instead of sending them to an external conversion server.',
      },
      {
        heading: 'Document Ordering, Page Preservation, and File Size',
        content: [
          'Before combining files, verify the sequence of both documents and individual pages. In ToolBox PDF Merger, each uploaded file (up to 50 MB per file) displays its detected page count and includes Move Up / Move Down controls so you can arrange cover letters, appendices, and invoices in exact order.',
          'If a document contains extra pages you do not want in the final packet, extract only the needed pages first with PDF Splitter. After merging, if the combined file is too large for email attachments, you can optimize it with PDF Compressor.',
        ],
        links: [
          { label: 'Merge PDFs Now', href: '/tools/pdf/pdf-merger' },
          { label: 'Split PDF Pages', href: '/tools/pdf/pdf-splitter' },
          { label: 'Compress Merged PDF', href: '/tools/pdf/pdf-compressor' },
        ],
      },
      {
        heading: 'Important Limitations: Password-Protected and Digitally Signed PDFs',
        content: [
          'Understanding technical PDF constraints prevents broken workflows when handling official or regulated files:',
        ],
        bullets: [
          'Password-protected PDFs: Files locked with an open-password or strict encryption cannot be decrypted without the password and may fail to load or copy cleanly.',
          'Digitally signed PDFs: Cryptographic digital signatures verify that a document has not changed since signing. Merging a signed PDF into a new container creates a new PDF structure, which invalidates the original signature.',
          'Large multi-file packets: Combining many high-resolution scanned PDFs increases total memory usage; keep individual files under 50 MB and split or compress oversized scans if needed.',
        ],
        keyTakeaway:
          'Never merge a cryptographically signed PDF if you must preserve its verifiable signature; keep signed originals separate or obtain a fresh signature on the final packet.',
      },
      {
        heading: 'Practical Document Organization Workflow',
        content: [
          'A reliable packet workflow follows three stages: extract only required pages using PDF Splitter, arrange and combine files in exact reading order with PDF Merger, and verify every page in your PDF viewer before sharing.',
        ],
      },
    ],
  },
  {
    slug: 'understanding-loan-emi-amortization',
    title: 'Understanding Loan EMI & Amortization: Formula, Examples, and Schedules',
    description:
      'Master the reducing-balance EMI formula, see how principal and interest shift each month with verified numerical examples, and learn how tenure and rates affect total cost.',
    category: 'calculators',
    datePublished: '2026-11-17T08:00:00Z',
    dateModified: '2026-12-03T03:00:00Z',
    author: {
      name: 'ToolBox Quantitative Research',
      role: 'Financial Systems Analyst',
    },
    readTimeMinutes: 7,
    primaryKeyword: 'reducing balance emi formula',
    secondaryKeywords: [
      'how is emi calculated formula',
      'loan amortization schedule',
      'principal and interest emi breakdown',
    ],
    relatedToolIds: ['emi-calculator', 'percentage-calculator', 'compound-interest-calculator'],
    sections: [
      {
        heading: 'What Is an Equated Monthly Installment (EMI)?',
        content: [
          'An Equated Monthly Installment (EMI) is a fixed scheduled payment made each month to repay a loan over an agreed tenure. Even though your monthly payment stays constant (on a fixed-rate loan), the internal split between interest and principal changes every single month.',
          'Early in the schedule, interest is calculated on the full remaining principal, so interest accounts for the larger share of each payment. As principal drops month by month, the interest share shrinks and more of each payment goes toward reducing the loan balance.',
        ],
      },
      {
        heading: 'The Reducing Balance EMI Formula (Monthly vs. Annual Rates)',
        content: [
          'Standard reducing-balance loans use the formula: EMI = [P × r × (1 + r)^n] / [(1 + r)^n - 1], where P is the loan principal, r is the monthly interest rate, and n is the total number of monthly installments.',
          'A common mistake is plugging an annual interest rate directly into r. Because payments occur monthly, convert the annual percentage rate first: r = Annual Rate / 12 / 100, and n = Years × 12. For a 0% interest loan (r = 0), EMI simplifies to P / n.',
        ],
        keyTakeaway:
          'Always divide the annual interest rate by 12 and by 100 before applying the monthly EMI formula.',
      },
      {
        heading: 'Worked Numerical Example & Sample Amortization Schedule',
        content: [
          'Consider an illustrative $250,000 loan at 6.5% annual interest over 15 years (180 months). Here r = 6.5 / 12 / 100 = 0.00541667. Applying the formula gives a monthly EMI of $2,177.77, total interest of $141,998.31, and total repayment of $391,998.31.',
          'Notice how the interest and principal components shift between Month 1 and Month 2:',
        ],
        table: {
          caption: 'Illustrative First Two Months — $250,000 Loan at 6.5% Annual Rate for 15 Years',
          headers: ['Month', 'Beginning Balance', 'Monthly EMI', 'Principal Paid', 'Interest Paid', 'Ending Balance'],
          rows: [
            ['1', '$250,000.00', '$2,177.77', '$823.60', '$1,354.17', '$249,176.40'],
            ['2', '$249,176.40', '$2,177.77', '$828.06', '$1,349.71', '$248,348.34'],
          ],
        },
        links: [
          { label: 'Run Your Own Numbers in EMI Calculator', href: '/tools/calculators/emi-calculator' },
        ],
      },
      {
        heading: 'How Interest Rates and Loan Tenure Change Total Cost',
        content: [
          'Extending a loan tenure lowers the required monthly EMI, but keeping the balance outstanding for more months increases cumulative interest substantially. Conversely, even a 1% increase in annual interest rate raises both monthly cash outflow and total interest.',
        ],
        table: {
          caption: 'Illustrative Impact of Tenure and Interest Rate on a $250,000 Principal',
          headers: ['Scenario', 'Annual Rate', 'Tenure', 'Monthly EMI', 'Total Interest', 'Total Payment'],
          rows: [
            ['Baseline', '6.5%', '15 years (180 mo)', '$2,177.77', '$141,998.31', '$391,998.31'],
            ['Longer Tenure', '6.5%', '20 years (240 mo)', '$1,863.93', '$197,343.88', '$447,343.88'],
            ['30-Year Tenure', '6.5%', '30 years (360 mo)', '$1,580.17', '$318,861.22', '$568,861.22'],
            ['Higher Rate', '7.5%', '15 years (180 mo)', '$2,317.53', '$167,155.56', '$417,155.56'],
          ],
        },
        links: [
          { label: 'Compare Percentages', href: '/tools/calculators/percentage-calculator' },
          { label: 'Explore Compound Growth', href: '/tools/calculators/compound-interest-calculator' },
        ],
      },
      {
        heading: 'Limitations of Illustrative EMI Calculations',
        content: [
          'These mathematical examples are strictly educational and assume a fixed interest rate, regular monthly payments, and no origination fees, insurance escrow, taxes, or prepayment penalties. They do not represent actual lending offers or personalized financial advice—always confirm exact repayment terms with your lender.',
        ],
        keyTakeaway:
          'Use reducing-balance schedules to compare scenarios, and verify lender-specific fees and rate adjustments before borrowing.',
      },
    ],
  },
  {
    slug: 'calculating-reading-time-and-speaking-speed',
    title: 'Calculating Reading Time and Speaking Speed: Words Per Minute Guide',
    description:
      'Learn how reading time and speaking speed are calculated in words per minute (WPM), see timing examples for 100, 500, and 1,000 words, and account for pauses.',
    category: 'text',
    datePublished: '2026-11-17T08:00:00Z',
    dateModified: '2026-12-03T03:00:00Z',
    author: {
      name: 'ToolBox Editorial Team',
      role: 'Content Strategists & Linguists',
    },
    readTimeMinutes: 5,
    primaryKeyword: 'speaking words per minute',
    secondaryKeywords: [
      'words per minute speech',
      'speech reading time',
      'reading time calculation',
      'how long does it take to read a speech',
    ],
    relatedToolIds: ['word-counter', 'character-counter', 'text-diff-checker'],
    relatedArticleSlugs: ['how-to-count-characters-with-and-without-spaces'],
    sections: [
      {
        heading: 'Silent Reading Speed vs. Speaking Speed',
        content: [
          'Estimating how long it takes to read an article silently is very different from estimating how long it takes to deliver a speech aloud. Silent reading skips vocalization and breath breaks, allowing most adult readers to scan general English prose at roughly 200 to 250 words per minute (WPM).',
          'Spoken delivery is naturally slower because speakers articulate every syllable, pause for breath, emphasize key ideas, and give listeners time to process information. As an illustrative baseline, ToolBox Word Counter uses 200 WPM for silent reading time and 130 WPM for speaking time.',
        ],
        keyTakeaway:
          'Silent reading averages ~200 WPM, while clear presentation speaking is closer to ~130 WPM. Never budget stage time using silent reading estimates.',
      },
      {
        heading: 'Reading Time and Speech Time Calculation Formulas',
        content: [
          'Both estimates use the same core formula: Time (minutes) = Total Word Count / Words Per Minute. To express fractional minutes in seconds, multiply the decimal remainder by 60.',
          'Note that ToolBox Word Counter rounds estimates up to whole minutes using Math.ceil(words / 200) for reading and Math.ceil(words / 130) for speaking, with a 1-minute minimum for non-empty text. For exact second-level speech timing, divide your word count by your practiced WPM directly.',
        ],
        bullets: [
          'Silent reading formula: Minutes = Word Count ÷ 200 (illustrative web reading baseline).',
          'Speaking time formula: Minutes = Word Count ÷ 130 (illustrative presentation baseline).',
          'Seconds conversion: Remaining Seconds = (Decimal Minutes - Whole Minutes) × 60.',
        ],
      },
      {
        heading: 'Practical Timing Examples: 100, 500, and 1,000 Words',
        content: [
          'The table below compares illustrative durations for common script lengths across silent reading (200 WPM) and three illustrative speaking paces: slow/deliberate (110 WPM), standard presentation (130 WPM), and brisk conversational (150 WPM).',
        ],
        table: {
          caption: 'Illustrative Reading and Speaking Durations by Word Count',
          headers: ['Word Count', 'Silent Reading (200 WPM)', 'Slow Speech (110 WPM)', 'Standard Speech (130 WPM)', 'Brisk Speech (150 WPM)'],
          rows: [
            ['100 words', '0 min 30 sec', '0 min 55 sec', '0 min 46 sec', '0 min 40 sec'],
            ['500 words', '2 min 30 sec', '4 min 33 sec', '3 min 51 sec', '3 min 20 sec'],
            ['1,000 words', '5 min 00 sec', '9 min 05 sec', '7 min 42 sec', '6 min 40 sec'],
          ],
        },
      },
      {
        heading: 'Why Pauses, Slides, and Audience Interaction Change Real Pace',
        content: [
          'Illustrative WPM averages assume continuous speaking without interruptions. Real speeches often include dramatic pauses, slide transitions, Q&A prompts, applause, or complex technical terminology that slows delivery.',
          'If your script includes data tables, acronyms, or audience interaction, add a 10% to 15% time buffer and rehearse once with a stopwatch.',
        ],
        links: [
          { label: 'Count Words & Estimate Time in Word Counter', href: '/tools/text/word-counter' },
          { label: 'Check Exact Length in Character Counter', href: '/tools/text/character-counter' },
        ],
        keyTakeaway:
          'ToolBox Word Counter includes built-in Reading Time (~200 WPM) and Speaking Time (~130 WPM) meters alongside word and character counts.',
      },
    ],
  },
  {
    slug: 'how-to-resize-image-in-pixels',
    title: 'How to Resize an Image in Pixels: Step-by-Step Guide',
    description:
      'Learn what image pixels mean, how aspect ratio, Fit Inside, Center Crop, and Stretch work, and how to resize photos to exact dimensions like 100x100 or 1080x1080 px.',
    category: 'image',
    datePublished: '2026-12-03T03:00:00Z',
    dateModified: '2026-12-17T06:40:00Z',
    author: {
      name: 'ToolBox Engineering Team',
      role: 'Web Performance Specialists',
    },
    readTimeMinutes: 5,
    primaryKeyword: 'how to resize an image in pixels',
    secondaryKeywords: [
      'change image width and height',
      'resize photo dimensions',
      'reduce image pixel size',
      'resize image to 100x100 pixels',
      'resize image to 1080x1080 pixels',
    ],
    relatedToolIds: ['image-resizer', 'image-compressor', 'png-to-webp'],
    relatedArticleSlugs: ['how-to-compress-images-without-losing-quality'],
    sections: [
      {
        heading: 'What Image Pixels Mean and How to Choose Dimensions',
        content: [
          'A digital raster image is a grid of tiny colored squares called pixels. When an image measures 1920 × 1080 px, it contains 1,920 pixels horizontally and 1,080 pixels vertically (roughly 2.07 million pixels total).',
          'Choosing the right target dimensions depends on where the image will appear: small avatars or thumbnails often use 100 × 100 px or 300 × 300 px, square social posts commonly use 1080 × 1080 px, and widescreen video thumbnails or hero banners use 1280 × 720 px or 1920 × 1080 px.',
        ],
        keyTakeaway:
          'Match pixel dimensions to your actual display container rather than shipping oversized camera files.',
      },
      {
        heading: 'Aspect Ratio and Resize Modes: Fit Inside, Center Crop, and Stretch',
        content: [
          'Aspect ratio is the proportional relationship between width and height (for example, 16:9 for widescreen or 1:1 for a square). When your target dimensions have a different aspect ratio from your original photo, ToolBox Image Resizer gives you three explicit ways to handle the mismatch:',
        ],
        bullets: [
          'Fit Inside (Contain): Scales the entire image down so it fits within your target width and height without cropping or distortion, preserving the original aspect ratio.',
          'Center Crop (Cover): Fills the exact target width and height completely by scaling proportionally and trimming excess edges from the center—ideal for 100 × 100 px avatars or 1080 × 1080 px squares.',
          'Stretch: Forces the image to the exact target width and height even if the aspect ratio differs, which can make subjects look squished or elongated.',
        ],
      },
      {
        heading: 'Practical Examples Using ToolBox Quick Presets',
        content: [
          'The ToolBox Image Resizer includes six one-click dimension presets plus custom width/height inputs, percentage scaling (10%–500%), and an Aspect Ratio Lock toggle. Selecting a preset applies the preset width and height immediately so you can hit exact dimensions without manual math.',
          'For example, if you start with a 400 × 300 px (4:3) photo: choosing 50% in Percentage mode scales both sides evenly to 200 × 150 px; applying the 100 × 100 px preset in Fit Inside mode outputs 100 × 75 px without cropping; and applying 100 × 100 px in Center Crop mode outputs an exact 100 × 100 px square by trimming the left and right edges.',
        ],
        table: {
          caption: 'Built-In ToolBox Image Resizer Presets & Common Uses',
          headers: ['Preset Dimensions', 'Aspect Ratio', 'Recommended Mode', 'Typical Use Case'],
          rows: [
            ['100 × 100 px', '1:1 (Square)', 'Center Crop or Fit Inside', 'Small icons, author avatars, compact thumbnails'],
            ['300 × 300 px', '1:1 (Square)', 'Center Crop or Fit Inside', 'Profile pictures, category cards'],
            ['600 × 600 px', '1:1 (Square)', 'Center Crop or Fit Inside', 'Product previews, blog thumbnails'],
            ['1080 × 1080 px', '1:1 (Square)', 'Center Crop', 'Square social media posts'],
            ['1280 × 720 px', '16:9 (HD)', 'Center Crop or Fit Inside', 'Video thumbnails, 720p web banners'],
            ['1920 × 1080 px', '16:9 (Full HD)', 'Center Crop or Fit Inside', 'Full-width hero images, presentation slides'],
          ],
        },
        links: [{ label: 'Resize Images in Pixels with Image Resizer', href: '/tools/image/image-resizer' }],
      },
      {
        heading: 'Common Image Resizing Mistakes to Avoid',
        content: [
          'Resizing pixels is straightforward, but a few common mistakes can hurt image sharpness or file size:',
        ],
        bullets: [
          'Upscaling small images: Enlarging a 200 × 200 px photo to 1920 × 1080 px cannot invent missing detail and produces blurry pixels.',
          'Using Stretch on portraits or logos: Always use Fit Inside or Center Crop unless distortion is intentional.',
          'Expecting an exact output KB size from pixel resizing alone: Reducing pixels usually shrinks file size, but exact byte size depends on image complexity and output format (PNG, JPG, or WebP). Use Image Compressor afterward if you need further file-size reduction.',
        ],
        links: [{ label: 'Optimize File Size with Image Compressor', href: '/tools/image/image-compressor' }],
        keyTakeaway:
          'Use Center Crop for exact square/16:9 frames, Fit Inside to keep the full scene intact, and Pair with Image Compressor when byte size matters.',
      },
    ],
  },
  {
    slug: 'how-to-count-characters-with-and-without-spaces',
    title: 'How to Count Characters With and Without Spaces',
    description:
      'Understand how character counters treat letters, spaces, punctuation, Unicode code points, grapheme clusters, and emojis, plus how custom limits work.',
    category: 'text',
    datePublished: '2026-12-03T03:00:00Z',
    dateModified: '2026-12-11T09:45:00Z',
    author: {
      name: 'ToolBox Editorial Team',
      role: 'Content Strategists & Linguists',
    },
    readTimeMinutes: 5,
    primaryKeyword: 'how to count characters with and without spaces',
    secondaryKeywords: [
      'character counter with spaces',
      'count characters without spaces',
      'grapheme clusters vs code points',
      'custom character limit counter',
    ],
    relatedToolIds: ['character-counter', 'word-counter'],
    relatedArticleSlugs: ['calculating-reading-time-and-speaking-speed'],
    sections: [
      {
        heading: 'With Spaces vs. Without Spaces: Letters, Digits, and Punctuation',
        content: [
          'Every character counter distinguishes between total characters (including spaces, tabs, and line breaks) and characters without spaces. Social networks, SMS gateways, and SEO title tags count spaces and punctuation toward your total limit, whereas some translation quotes or editorial briefs exclude whitespace.',
          'In the ToolBox Character Counter, "Letters" counts alphabetic characters only, while total "Characters" includes letters, digits, spaces, line breaks, and punctuation/symbols. For example, "Hello world!" has 12 total characters, 11 characters without spaces, 10 letters, 1 space, and 1 punctuation symbol.',
        ],
      },
      {
        heading: 'Unicode Code Points, Grapheme Clusters, and Emoji Counting',
        content: [
          'Modern text often includes emojis and accented characters, where different counting methods produce different numbers. A standard JavaScript string `.length` counts UTF-16 code units, which splits many emojis into 2 units. Iterating by Unicode code points counts each code point once, while grapheme cluster segmentation (`Intl.Segmenter`) counts what a human reader perceives as a single visual character.',
          'ToolBox Character Counter reports total Unicode code points as its primary character count and also displays a separate Grapheme Clusters metric so you can spot multi-code-point emojis.',
        ],
        table: {
          caption: 'Verified Counting Behavior Across Text & Emoji Examples',
          headers: ['Sample Text', 'Total Characters (Code Points)', 'Without Spaces', 'Grapheme Clusters', 'UTF-16 Code Units'],
          rows: [
            ['Hello world', '11', '10', '11', '11'],
            ['Hello 👋', '7', '6', '7', '8'],
            ['👨‍👩‍👧‍👦 (ZWJ family emoji)', '7', '7', '1', '11'],
          ],
        },
        keyTakeaway:
          'Complex emojis joined by Zero-Width Joiners count as 1 visual grapheme cluster even though they contain multiple Unicode code points.',
      },
      {
        heading: 'Custom Character Limits and Remaining-Character Calculations',
        content: [
          'When writing for a strict form field, you need to know how many characters remain—or by how many characters you are over—without losing your draft. ToolBox Character Counter includes built-in platform meters (Google SEO Title: 60, Meta Description: 160, Instagram Bio: 150, SMS: 160, X / Twitter: 280, LinkedIn Post: 3,000) plus a Custom Limit input (1 to 10,000,000).',
          'Remaining characters are calculated as Limit - Total Characters. If you set a custom limit of 20 and type "ToolBox Live" (12 characters), the counter shows "8 characters remaining" while keeping your full text intact without truncating it.',
        ],
        links: [
          { label: 'Open Character Counter', href: '/tools/text/character-counter' },
          { label: 'Check Reading Time in Word Counter', href: '/tools/text/word-counter' },
        ],
      },
    ],
  },
  {
    slug: 'how-to-reduce-pdf-file-size-online',
    title: 'How to Reduce PDF File Size Online: Methods and Limitations',
    description:
      'Understand why PDFs get large, the difference between structural optimization and image-based rasterization, and how to choose the right PDF compression mode.',
    category: 'pdf',
    datePublished: '2026-12-03T03:00:00Z',
    dateModified: '2026-12-11T09:45:00Z',
    author: {
      name: 'ToolBox Security Team',
      role: 'Document Security Analysts',
    },
    readTimeMinutes: 6,
    primaryKeyword: 'how to reduce pdf file size',
    secondaryKeywords: [
      'compress pdf online',
      'structural pdf optimization',
      'reduce scanned pdf size',
    ],
    relatedToolIds: ['pdf-compressor', 'pdf-merger', 'pdf-splitter'],
    relatedArticleSlugs: ['guide-to-merging-pdfs-securely'],
    sections: [
      {
        heading: 'Why PDF Files Become Large',
        content: [
          'A PDF file can grow large for two very different reasons: uncompressed internal object tables or embedded high-resolution raster images (such as scanned pages, camera photos, or exported presentation slides).',
          'Because text-based PDFs and scanned PDFs store data differently, no single compression technique works identically on every document, and no tool can honestly guarantee a fixed compression percentage across all files.',
        ],
      },
      {
        heading: 'Mode 1: Structural Optimization (Lossless Text & Vector Preservation)',
        content: [
          'ToolBox PDF Compressor defaults to Structure Optimization, which re-serializes internal PDF objects using compressed object streams via pdf-lib. It does not re-encode or rasterize pages.',
          'This mode preserves selectable text, crisp vector graphics, clickable hyperlinks, and original page dimensions. It works well on bloated text-heavy exports, though already-optimized PDFs or image-heavy scans may see little or no size drop.',
        ],
      },
      {
        heading: 'Mode 2: Image-Based Compression (Balanced vs. Compact)',
        content: [
          'For scanned documents or image-heavy PDFs where structural optimization is not enough, ToolBox PDF Compressor offers an explicit opt-in Image-Based Compression (Rasterize) mode with two presets:',
        ],
        table: {
          caption: 'ToolBox PDF Compressor Processing Modes & Trade-Offs',
          headers: ['Mode / Preset', 'Technical Behavior', 'Selectable Text & Links', 'Best For'],
          rows: [
            ['Structure Optimization', 'Re-packs PDF object streams (lossless)', 'Preserved', 'Text documents, forms, ebooks, clickable links'],
            ['Image-Based: Balanced', 'Renders pages at 1.5× scale, 75% JPEG', 'Converted to page images', 'Scanned PDFs needing clear readability'],
            ['Image-Based: Compact', 'Renders pages at 1.0× scale, 55% JPEG', 'Converted to page images', 'Strict email size limits on image-heavy scans'],
          ],
        },
        bullets: [
          'Trade-offs of rasterization: Converting pages to JPEG images removes selectable text, vector sharpness, clickable hyperlinks, interactive forms, and digital signatures.',
          'Safety limits & cancellation: ToolBox PDF Compressor supports files up to 50 MB, caps image-based rasterization at 50 pages (and 16 MP per page), and provides a Cancel button mid-run.',
          'When output is larger: Re-rasterizing an already-tiny text PDF can actually increase file size. ToolBox reports honest output sizes and lets you download the original PDF if compression does not shrink it.',
        ],
        links: [{ label: 'Open PDF Compressor', href: '/tools/pdf/pdf-compressor' }],
        keyTakeaway:
          'Start with Structure Optimization to keep text and links intact; opt into Balanced or Compact rasterization only for oversized scanned or image-heavy PDFs.',
      },
      {
        heading: 'Handling Multi-Page or Encrypted Documents',
        content: [
          'Encrypted or password-protected PDFs must be unlocked before compression. If you have a large document exceeding 50 pages and want to rasterize specific sections, split the file first with PDF Splitter, compress the needed pages, and recombine them if necessary.',
        ],
        links: [
          { label: 'Split Large PDFs', href: '/tools/pdf/pdf-splitter' },
          { label: 'Merge PDFs Securely', href: '/tools/pdf/pdf-merger' },
        ],
      },
    ],
  },
  {
    slug: 'how-to-compare-text-and-code-online',
    title: 'How to Compare Two Text or Code Files Online',
    description:
      'Learn how text diff comparison highlights added, removed, and unchanged content using Split and Unified views, Line vs. Word mode, and Ignore Case.',
    category: 'text',
    datePublished: '2026-12-03T03:00:00Z',
    dateModified: '2026-12-17T06:40:00Z',
    author: {
      name: 'ToolBox Engineering Team',
      role: 'Developer Productivity Specialists',
    },
    readTimeMinutes: 5,
    primaryKeyword: 'how to compare two texts online',
    secondaryKeywords: [
      'compare code differences',
      'text comparison',
      'configuration file comparison',
      'line-by-line text comparison',
      'ignore case comparison',
    ],
    relatedToolIds: ['text-diff-checker', 'json-formatter', 'word-counter', 'character-counter'],
    sections: [
      {
        heading: 'What a Text Diff Means: Added, Removed, and Unchanged Content',
        content: [
          'A text diff compares an Original text against a Modified text and highlights exactly what changed between them. Every segment is classified into one of three states: Removed (present only in the original), Added (present only in the modified version), or Unchanged (identical in both).',
          'ToolBox Text Diff Checker runs directly in your browser by pasting text or selecting local UTF-8 plain-text and source-code files (up to 1 MiB per file, with an automatic diff guard up to 150,000 combined characters). Binary formats such as PDF, Word, Excel, and images are rejected because the tool compares plain text rather than document formatting.',
        ],
        keyTakeaway:
          'Diffs isolate exact additions and deletions so you do not have to eyeball two long documents side by side.',
      },
      {
        heading: 'Choosing Split vs. Unified View and Line vs. Word Granularity',
        content: [
          'Different comparison tasks benefit from different layouts and granularity:',
        ],
        bullets: [
          'Split View: Places Original and Modified content side by side with line numbers—ideal for comparing configuration files or refactoring functions.',
          'Unified View: Combines additions and removals into a single vertical stream—useful on narrower screens or when scanning sequential edits.',
          'Lines Mode: Compares line by line and tracks original and modified line numbers.',
          'Words Mode: Highlights word-level changes inside a paragraph, making it easier to spot single-word prose edits.',
        ],
      },
      {
        heading: 'Using Ignore Case, Ignore Whitespace, and Copy Diff in Practice',
        content: [
          'When comparing SQL keywords, environment keys, or prose where capitalization changed without altering meaning, enable Ignore Case. In ToolBox Text Diff Checker, comparing "Alpha" and "alpha" with Ignore Case active reports "1 Unchanged" while preserving the visible text. Similarly, enabling Ignore Whitespace ignores indentation or repeated spaces so formatting-only edits in JSON or config files do not clutter your diff.',
          'Once you finish reviewing changes, click Copy Diff to copy a plain-text summary prefixed with "+ " for added lines, "- " for removed lines, and two spaces for unchanged lines (or bracketed markers in Words mode). Note that Text Diff Checker performs lexical line/word comparison rather than language-specific syntax/AST parsing.',
          'For large comparisons exceeding 1,000 logical rows, the preview paginates into 1,000-row pages with Previous and Next controls to keep your browser responsive. Results remain complete: full summary statistics are preserved and Copy Diff copies the entire comparison across all pages rather than only the visible preview page.',
        ],
        table: {
          caption: 'Original Example: Interpreting Text & Config Diff Output',
          headers: ['Original Input', 'Modified Input', 'Active Option', 'Observed Result'],
          rows: [
            ['PORT=3000\nDEBUG=false', 'PORT=3000\nDEBUG=true', 'Default (Lines)', 'Line 1 Unchanged; Line 2 Removed (- DEBUG=false) and Added (+ DEBUG=true)'],
            ['Alpha', 'alpha', 'Ignore Case', '1 Unchanged (displayed casing preserved)'],
            ['{\n  "a": 1\n}', '{\n    "a": 1\n}', 'Ignore Whitespace', 'Indentation-only spacing ignored (Unchanged)'],
          ],
        },
        links: [
          { label: 'Open Online Text Diff Checker to Compare Text & Code', href: '/tools/text/text-diff-checker' },
          { label: 'Format JSON Before Comparing', href: '/tools/text/json-formatter' },
        ],
      },
      {
        heading: 'Practical Configuration & Code Comparison Tip',
        content: [
          'Before comparing minified JSON payloads, format both snippets first using JSON Formatter so each key sits on its own line. Line-by-line diffing will then pinpoint the exact modified property and line number cleanly.',
        ],
      },
    ],
  },
];

export function getArticleBySlug(slug: string): ArticleDefinition | undefined {
  return ARTICLES.find((a) => a.slug === slug);
}

export function getArticlesByCategory(category: ToolCategory): ArticleDefinition[] {
  return ARTICLES.filter((a) => a.category === category);
}

export function getRelatedArticlesForTool(toolId: string): ArticleDefinition[] {
  return ARTICLES.filter((a) => a.relatedToolIds.includes(toolId));
}
