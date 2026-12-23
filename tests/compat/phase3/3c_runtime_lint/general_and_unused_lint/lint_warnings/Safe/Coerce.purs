module Safe.Coerce where

import Prim.Coerce (class Coercible)

foreign import coerceImpl :: forall a b. a -> b

coerce :: forall a b. Coercible a b => a -> b
coerce = coerceImpl
