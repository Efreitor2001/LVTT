import Link from 'next/link';

export default function Brand() {
 return <Link className="brand" href="/" aria-label="Lucifer Virtual Table" title="Lucifer Virtual Table">
  <span className="brand-mark" aria-hidden="true"/>
  <span>Lucifer <strong>VTT</strong></span>
 </Link>;
}
