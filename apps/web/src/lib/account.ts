import { type Accessor, createContext, useContext } from "solid-js";
import type { Me } from "@verbatim/contract";

type Account = {
  me: Accessor<Me>;
  /** Loads the person again after their account or pairing changed. */
  reload: () => void;
};

/** The signed-in person. The shell provides it; a route component gets no props from the router. */
export const AccountContext = createContext<Account>();

export const useAccount = (): Account => useContext(AccountContext);
