module Data.Newtype where

class Newtype :: Type -> Type -> Constraint
class Newtype t a | t -> a

foreign import coerceImpl :: forall a b. a -> b

wrap :: forall t a. Newtype t a => a -> t
wrap = coerceImpl

unwrap :: forall t a. Newtype t a => t -> a
unwrap = coerceImpl
