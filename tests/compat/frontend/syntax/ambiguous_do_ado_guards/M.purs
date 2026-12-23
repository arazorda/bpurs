module M where

data Id a = Id a

bind :: forall a b. Id a -> (a -> Id b) -> Id b
bind (Id x) f = f x

discard :: forall a b. Id a -> (a -> Id b) -> Id b
discard (Id x) f = f x

map :: forall a b. (a -> b) -> Id a -> Id b
map f (Id x) = Id (f x)

apply :: forall a b. Id (a -> b) -> Id a -> Id b
apply (Id f) (Id x) = Id (f x)
