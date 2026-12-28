import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { Cover, FeaturedShelf, useCatalog } from "./Shelf";
import { booksPath, latestAccessions, type Book } from "./catalogApi";
import { joinUrl, loginUrl } from "./MemberLinks";
export function Photograph({
  reading = false,
  primary = false,
}: {
  reading?: boolean;
  primary?: boolean;
}) {
  const name = reading ? "reading" : "shelf";
  const [small, large] = reading ? [640, 1280] : [720, 1440];
  return (
    <img
      className="photograph"
      alt={
        reading
          ? "Open books on a sunlit wooden table"
          : "Warm light falling across rows of library shelves"
      }
      src={"/images/" + name + "-" + large + ".webp"}
      srcSet={`/images/${name}-${small}.webp ${small}w, /images/${name}-${large}.webp ${large}w`}
      sizes="(max-width: 760px) 100vw, 68vw"
      loading={primary ? "eager" : "lazy"}
      fetchPriority={primary ? "high" : "auto"}
    />
  );
}
export function Home() {
  const catalog = useCatalog<Book[]>(booksPath());
  const newest = catalog.result?.data ? latestAccessions(catalog.result.data) : [];
  const featured = newest[0];
  const categoryShelves = Array.from(
    newest.reduce((map, book) => {
      const cat = book.category?.trim();
      if (cat && !map.has(cat)) map.set(cat, book);
      return map;
    }, new Map<string, Book>()),
  ).slice(0, 4);

  return (
    <>
      <section className="edition">
        <header className="edition-heading">
          <p className="edition-label">Library &amp; reading room</p>
          <h1>Find your next<br /><em>favorite book.</em></h1>
          <form className="edition-search" role="search" action="/discover">
            <Search aria-hidden="true" size={20} />
            <input type="search" name="search" aria-label="Search by title or author" placeholder="Title or author" />
            <button className="button">Search</button>
          </form>
          <div className="edition-links">
            <Link className="under" to="/discover">Browse the catalog <ArrowRight /></Link>
            <a className="under" href={loginUrl}>My bookshelf <ArrowUpRight /></a>
          </div>
        </header>
        <div className="edition-photo">
          <Photograph reading primary />
          {featured && (
            <Link className="edition-feature" to={"/discover/" + featured.id}>
              <Cover book={featured} priority />
              <div>
                <p className="edition-label">Latest arrival</p>
                <h2>{featured.title}</h2>
                <p>{featured.author}</p>
              </div>
              <ArrowUpRight aria-hidden="true" size={20} />
            </Link>
          )}
        </div>
      </section>
      <div className="shelf-wrap">
        <FeaturedShelf {...catalog} />
      </div>
      {categoryShelves.length > 0 && (
        <section className="home-categories" aria-labelledby="home-category-heading">
          <header className="catalog-mast">
            <h2 id="home-category-heading">Browse by subject</h2>
            <Link to="/discover">
              All categories <span aria-hidden="true">›</span>
            </Link>
          </header>
          <ul className="home-cat-grid">
            {categoryShelves.map(([name, sample]) => (
              <li key={name}>
                <Link
                  className="home-cat-card"
                  to={`/discover?category=${encodeURIComponent(name)}`}
                >
                  <span className="home-cat-stage" aria-hidden="true">
                    <span className="home-cat-book">
                      <Cover book={sample} />
                    </span>
                  </span>
                  <span className="home-cat-name">{name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="reader-guide">
        <div>
          <h2>At the library</h2>
          <p>
            Athenaeum brings students, readers and first-time borrowers to the
            same shelves.
          </p>
          <Link className="under" to="/about">
            About Athenaeum <ArrowRight />
          </Link>
        </div>
        <dl>
          {[
            [
              "Borrow a copy",
              "Choose a physical book and confirm your loan in the member catalog.",
            ],
            [
              "Reserve a title",
              "Join the queue for a book that’s out. Your bookshelf shows when a copy is ready.",
            ],
            [
              "Keep reading",
              "Check due dates, renew eligible loans and revisit your borrowing history.",
            ],
          ].map(([name, body]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{body}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="invitation">
        <div>
          <h2>
            A bookshelf <em>of your own.</em>
          </h2>
          <p>Join Athenaeum to borrow books and keep track of your reading.</p>
        </div>
        <a className="button" href={joinUrl}>
          Become a member <ArrowUpRight />
        </a>
      </section>
    </>
  );
}
