import Link from 'next/link';
import {redirect} from 'next/navigation';
import {ArrowRight, LogIn, Play, Plus, Ticket} from 'lucide-react';
import Brand from '../components/Brand';
import {getCurrentUser} from '../lib/server/auth';
import {invitationPath, worldPath} from '../lib/table-routes';

const news = [
  {title: 'Когда здоровье на нуле', text: 'Спасброски от смерти, стабилизация и последствия добивающих ударов по D&D 5e.'},
  {title: 'Больше контроля над картой', text: 'Видимые области способностей, ластик для тумана войны и настраиваемое освещение.'},
  {title: 'Один стол для всей группы', text: 'Вход по приглашению, общая звуковая атмосфера и загрузка своих токенов.'},
];

export default async function Home({searchParams}: {
  searchParams: Promise<{invite?: string | string[]; world?: string | string[]; setup?: string | string[]; invitation?: string}>;
}) {
  const {invite, world, setup, invitation} = await searchParams;
  if (typeof invitation === 'string') {
    const input = invitation.trim();
    let token = input;
    if (input.includes('?')) {
      const query = input.slice(input.indexOf('?') + 1).split('#')[0];
      token = new URLSearchParams(query).get('invite') ?? '';
    }
    redirect(invitationPath(/^[a-z\d-]{32,100}$/i.test(token) ? token : ''));
  }
  if (typeof invite === 'string') redirect(invitationPath(invite));
  if (typeof world === 'string' && world) redirect(worldPath(world));
  if (setup === '1') redirect('/table?setup=1');
  const user = await getCurrentUser();
  const account = user ? '/account' : '/login';

  return (
    <div className="home-page">
      <header className="home-nav">
        <Brand/>
        <nav aria-label="Главная навигация">
          <Link href="/table?demo=1">Демо</Link>
          <a href="#news">Новости</a>
        </nav>
        <form className="home-join" action="/">
          <label>
            <Ticket size={18} aria-hidden="true"/>
            <input aria-label="Присоединиться к игре" name="invitation" placeholder="Ссылка или код приглашения" required maxLength={1024} autoComplete="off"/>
          </label>
          <button className="secondary" aria-label="Войти по приглашению" title="Войти по приглашению"><ArrowRight size={19}/></button>
        </form>
        <Link className="home-account" href={account}><LogIn size={17}/>{user ? 'Мои кампании' : 'Войти'}</Link>
      </header>
      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-container home-hero-content">
            <h1 id="home-title">Соберите группу.<br/>Откройте карту.</h1>
            <p>Виртуальный стол для ролевых игр. Ведите кампании, бросайте кости и играйте с друзьями на 2D- и 3D-картах.</p>
            <div className="home-actions">
              <Link href="/table?demo=1" className="primary"><Play size={17} fill="currentColor"/>Открыть демо</Link>
              <Link href="/table?setup=1" className="secondary"><Plus size={19}/>Создать кампанию</Link>
            </div>
          </div>
        </section>
        <section className="home-container home-news" id="news" aria-labelledby="news-title">
          <div className="home-section-heading"><h2 id="news-title">Новости стола</h2><time dateTime="2026-12-13">13 декабря 2026</time></div>
          <div className="home-news-grid">
            {news.map(({title, text}) => (
              <article key={title}><div className="chapter-art" aria-hidden="true"/><h3>{title}</h3><p>{text}</p></article>
            ))}
          </div>
        </section>
      </main>
      <footer className="home-container home-footer"><span>Lucifer VTT</span><Link href="/table?demo=1">Попробовать стол <ArrowRight size={14}/></Link></footer>
    </div>
  );
}
