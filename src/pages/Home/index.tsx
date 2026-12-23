// Home: the Spotify-style home page. Its sections are filled from Synx by the data shim.
import { FC, memo, RefObject } from 'react';
import HomePageContainer from './container';

interface HomeProps {
  container: RefObject<HTMLDivElement | null>;
}

export const Home: FC<HomeProps> = memo((props) => <HomePageContainer {...props} />);

Home.displayName = 'Home';

export default Home;
